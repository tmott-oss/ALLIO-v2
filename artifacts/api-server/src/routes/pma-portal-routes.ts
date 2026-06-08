/**
 * PMA Portal Routes — implementation of the 5-step new-clinic PMA filing
 * wizard plus the admin / agent / onboarding surface consumed by the
 * `pma-filing-manager` artifact frontend.
 *
 * Public access policy (per Task #201/#203 spec):
 *   - GET  /api/portal/clinics              → public list of registered PMAs
 *   - GET  /api/portal/:pmaId/token         → public, mints HMAC token
 *   - GET  /api/portal/:pmaId               → public read (no auth)
 *   - GET  /api/portal/:pmaId/documents     → public structured docs read
 *   - GET  /api/pmas, /api/pmas/:id         → trustee/admin (locked down
 *                                             before beta-testing rollout)
 *   - POST /api/portal/* wizard writes      → portal token (x-portal-token)
 *                                             OR trustee/admin auth
 *   - POST /api/pmas, PATCH /api/pmas/:id   → trustee/admin
 *   - /api/admin/*                          → trustee/admin
 *   - /api/agent/*                          → trustee/admin
 */
import type { Express, Request, Response, NextFunction } from "express";
import { db } from "../db";
import {
  pmas,
  pmaDocuments,
  pmaMembers,
  pmaFilingSteps,
  pmaContactMessages,
  pmaDocumentSubmissions,
  pmaDriveFiles,
  pmaChatConversations,
  pmaChatMessages,
} from "@shared/schema";
import { eq, and, asc, desc } from "drizzle-orm";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { z } from "zod";
import { requireRole } from "../middleware/auth";
import {
  portalRegisterRateLimiter,
  portalTokenRateLimiter,
  portalEmailRateLimiter,
} from "../middleware/rate-limiter";

interface JsonbContent { content?: unknown }
function jsonbToString(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "content" in (v as JsonbContent)) {
    return String((v as JsonbContent).content ?? "") || null;
  }
  return null;
}
function actorEmail(req: Request, fallback?: string): string {
  const u = (req as Request & { user?: { email?: string } }).user;
  return u?.email || fallback || "admin";
}
import {
  AUTOMATION_TASKS,
  appendMessage,
  createConversation,
  generateDocumentByType,
  getConversation,
  isAddendumStateSupported,
  listConversations,
  streamPmaDefenderChat,
  analyzeDocument,
  generateArticlesOfAssociation,
  generateBylaws,
  generateUnifiedMembershipContract,
  generateNetworkAffiliationAgreement,
  generatePMADefenderResponse,
  type ClinicPMAData,
  type PmaChatTurn,
} from "../services/pma-agent";
import { sendEmail } from "../services/gmail";

const PORTAL_TOKEN_SECRET =
  process.env.SESSION_SECRET ||
  process.env.PREVIEW_TOKEN_SECRET ||
  randomBytes(32).toString("hex");
const PORTAL_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function generatePortalToken(pmaId: number): string {
  const ts = Date.now().toString();
  const payload = `${pmaId}:${ts}`;
  const sig = createHmac("sha256", PORTAL_TOKEN_SECRET).update(payload).digest("hex");
  return `${payload}:${sig}`;
}

export function validatePortalToken(token: string): number | null {
  const parts = token.split(":");
  if (parts.length !== 3) return null;
  const [pmaIdStr, tsStr, sig] = parts;
  const pmaId = parseInt(pmaIdStr, 10);
  const ts = parseInt(tsStr, 10);
  if (Number.isNaN(pmaId) || Number.isNaN(ts)) return null;
  if (Date.now() - ts > PORTAL_TOKEN_MAX_AGE_MS) return null;
  const expected = createHmac("sha256", PORTAL_TOKEN_SECRET)
    .update(`${pmaIdStr}:${tsStr}`)
    .digest("hex");
  try {
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return null;
    return timingSafeEqual(a, b) ? pmaId : null;
  } catch {
    return null;
  }
}

/**
 * Portal invite signature — a non-expiring HMAC over the pmaId that proves
 * the holder was given the portal URL by the clinic-onboarding flow (or by
 * a trustee). Used to gate the token-minting endpoint so that strangers
 * who merely guess a clinic ID cannot obtain write access.
 */
export function generatePortalInvite(pmaId: number): string {
  return createHmac("sha256", PORTAL_TOKEN_SECRET)
    .update(`invite:${pmaId}`)
    .digest("hex");
}

export function validatePortalInvite(pmaId: number, sig: string): boolean {
  if (!sig || typeof sig !== "string") return false;
  const expected = generatePortalInvite(pmaId);
  try {
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/** Resolves the pmaId being acted on from common payload locations. */
function pickPmaId(req: Request): number | null {
  const params = req.params as Record<string, string | undefined>;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const candidates: Array<unknown> = [params.pmaId, params.id, body.pmaId];
  for (const c of candidates) {
    if (c == null) continue;
    const n = typeof c === "number" ? c : parseInt(String(c), 10);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Portal-write gate: accepts either a valid `x-portal-token` header that
 * matches the pmaId being acted on, OR a logged-in trustee/admin session.
 */
function portalWriteGate() {
  const trusteeOrAdmin = requireRole("trustee", "admin");
  return async (req: Request, res: Response, next: NextFunction) => {
    const tokenHeader = req.header("x-portal-token");
    const pmaId = pickPmaId(req);
    if (tokenHeader && pmaId != null) {
      const tokenPmaId = validatePortalToken(tokenHeader);
      if (tokenPmaId === pmaId) return next();
    }
    return trusteeOrAdmin(req, res, next);
  };
}

function buildClinicData(pma: any, members: any[], formData?: any): ClinicPMAData {
  const fd = formData || {};
  const officers: ClinicPMAData["officers"] = [];
  if (fd.principalOfficerName) {
    officers.push({
      fullName: fd.principalOfficerName,
      role: fd.principalOfficerTitle || "Trustee",
      email: fd.principalOfficerEmail || undefined,
    });
  }
  if (Array.isArray(fd.additionalOfficers)) {
    for (const o of fd.additionalOfficers) {
      if (o?.name) officers.push({ fullName: o.name, role: o.title || "Officer", email: o.email || undefined });
    }
  }
  if (officers.length === 0) {
    for (const m of members) {
      officers.push({ fullName: m.name, role: m.role || "Member", email: m.email || undefined });
    }
  }
  if (officers.length === 0) {
    officers.push({ fullName: "[TRUSTEE NAME]", role: "Trustee" });
  }

  const address = [fd.clinicAddress, fd.clinicCity, fd.clinicState, fd.clinicZip]
    .filter(Boolean)
    .join(", ") || pma.city || "";

  return {
    clinicName: pma.name,
    pmaName: fd.customPmaName || pma.name,
    state: fd.clinicState || pma.state || "",
    city: fd.clinicCity || pma.city || "",
    address,
    practiceType: fd.clinicType || pma.clinicType || "Holistic Health",
    officers,
    governanceRules: {
      meetingSchedule: fd.meetingFrequency,
      votingProcedure: fd.votingRights,
      memberAdmission: fd.membershipRequirements,
    },
  };
}

async function upsertPmaDocument(
  pmaId: number,
  type: string,
  title: string,
  content: string,
): Promise<void> {
  const existing = await db
    .select()
    .from(pmaDocuments)
    .where(and(eq(pmaDocuments.pmaId, pmaId), eq(pmaDocuments.type, type)));
  if (existing.length > 0) {
    await db
      .update(pmaDocuments)
      .set({
        title,
        content,
        version: (existing[0].version || 1) + 1,
        updatedAt: new Date(),
      })
      .where(eq(pmaDocuments.id, existing[0].id));
  } else {
    await db.insert(pmaDocuments).values({ pmaId, type, title, content });
  }
}

function generateStateAddendum(state: string, pmaName: string): { content: string; state: string; version: string } {
  const version = "FFPMA-ADD-1.0";
  const stateLower = (state || "").toLowerCase();

  const NY = `STATE-SPECIFIC ADDENDUM — NEW YORK
${version}

${pmaName} — NEW YORK MEMBERS

This Addendum supplements the Unified Membership Contract (FFPMA-UMC-2.0)
for members residing in or receiving services in the State of New York.

ARTICLE I — NEW YORK PUBLIC HEALTH LAW DISCLOSURE

The Member acknowledges that ${pmaName} operates as a Private Membership
Association under the constitutional protections of the 1st and 14th
Amendments and is NOT a clinic, hospital, or health-care facility regulated
by NY Public Health Law Article 28. Services rendered within the private
domain are non-public and outside the scope of NYS Department of Health
licensing.

ARTICLE II — NEW YORK EDUCATION LAW (TITLE VIII) ACKNOWLEDGEMENT

The Member acknowledges that any practitioner providing services within the
Association is acting as a private member-to-member service provider, not
as a state-licensed practitioner under NY Education Law Title VIII, except
where the practitioner independently chooses to also offer state-regulated
services in a separate, public capacity.

ARTICLE III — NEW YORK ARBITRATION CLAUSE

Any dispute arising out of this membership shall be resolved by binding
arbitration administered under the rules of the American Arbitration
Association, with venue in New York County, New York. The Member knowingly
and voluntarily waives the right to a court trial.

ARTICLE IV — NEW YORK CONSUMER NOTICE WAIVER

The Member acknowledges that the consumer-protection notices required by
NY General Business Law Article 22-A apply to public-facing commerce, NOT
to private associational activity, and the Member waives any claim premised
on the absence of such notices within the private domain of the Association.

SIGNATURES:

Member: _________________________________ Date: _______________
Print Name: _________________________________

Authorized Officer (${pmaName}): _________________________________ Date: _______________
`.trim();

  const CA = `STATE-SPECIFIC ADDENDUM — CALIFORNIA
${version}

${pmaName} — CALIFORNIA MEMBERS

This Addendum supplements the Unified Membership Contract (FFPMA-UMC-2.0)
for members residing in or receiving services in the State of California.

ARTICLE I — CALIFORNIA BUSINESS & PROFESSIONS CODE DISCLOSURE

The Member acknowledges that ${pmaName} operates as a Private Membership
Association protected by the 1st and 14th Amendments and is NOT a "business"
within the meaning of California Business & Professions Code §§ 17200 et seq.
Services delivered inside the private domain are member-to-member and outside
the regulatory jurisdiction of the California Department of Consumer Affairs
and its constituent boards.

ARTICLE II — CALIFORNIA HEALTH & SAFETY CODE ACKNOWLEDGEMENT

Any wellness, nutritional, energetic, or holistic services rendered within
the Association are private member services and are NOT "health facility"
services regulated under California Health & Safety Code Division 2.

ARTICLE III — CCPA / CPRA WAIVER

The Member acknowledges that the California Consumer Privacy Act (CCPA) and
California Privacy Rights Act (CPRA) govern public-commercial data flows,
and Member voluntarily WAIVES any CCPA/CPRA rights with respect to data
shared inside the private Association in exchange for the constitutional
privacy protections of the private domain. The Member retains the right to
withdraw membership at any time.

ARTICLE IV — CALIFORNIA ARBITRATION CLAUSE

Any dispute arising out of this membership shall be resolved by binding
arbitration administered under the rules of JAMS, with venue in Los Angeles
County, California. The Member knowingly and voluntarily waives the right
to a jury trial.

SIGNATURES:

Member: _________________________________ Date: _______________
Print Name: _________________________________

Authorized Officer (${pmaName}): _________________________________ Date: _______________
`.trim();

  if (stateLower === "new york") return { content: NY, state: "New York", version };
  if (stateLower === "california") return { content: CA, state: "California", version };
  // Generic fallback for any other state — should not normally be requested.
  const generic = `STATE-SPECIFIC ADDENDUM — ${state.toUpperCase()}
${version}

${pmaName} — ${state} MEMBERS

This Addendum supplements the Unified Membership Contract (FFPMA-UMC-2.0)
for members residing in or receiving services in the State of ${state}.
The Member acknowledges that ${pmaName} operates as a Private Membership
Association under 1st and 14th Amendment protection and that all services
are rendered in the private domain, outside ${state} state regulatory
jurisdiction.

SIGNATURES:

Member: _________________________________ Date: _______________
Authorized Officer: _________________________________ Date: _______________
`.trim();
  return { content: generic, state, version };
}

async function emailFormationDocs(
  pmaId: number,
  pmaName: string,
  recipient: string,
  docs: { articles?: string; bylaws?: string; memberContract?: string; networkAgreement?: string; stateAddendum?: string },
): Promise<{ ok: boolean; error?: string }> {
  if (!recipient) return { ok: false, error: "no recipient" };
  const sections: string[] = [];
  if (docs.articles) sections.push(`<h2>Articles of Association</h2><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(docs.articles)}</pre>`);
  if (docs.bylaws) sections.push(`<h2>Bylaws</h2><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(docs.bylaws)}</pre>`);
  if (docs.memberContract) sections.push(`<h2>Unified Membership Contract</h2><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(docs.memberContract)}</pre>`);
  if (docs.networkAgreement) sections.push(`<h2>Network Affiliation Agreement</h2><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(docs.networkAgreement)}</pre>`);
  if (docs.stateAddendum) sections.push(`<h2>State-Specific Addendum</h2><pre style="white-space:pre-wrap;font-family:Georgia,serif">${escapeHtml(docs.stateAddendum)}</pre>`);
  if (sections.length === 0) return { ok: false, error: "no documents to send" };

  const html = `<div style="font-family:Arial,sans-serif;max-width:800px;margin:0 auto"><h1>${escapeHtml(pmaName)} — Formation Documents</h1><p>Below are your PMA formation documents. You can also access them anytime at your portal:</p><p><a href="${process.env.PUBLIC_APP_URL || "https://forgottenformula.com"}/pma-filing-manager/portal/${pmaId}/documents">View in Portal →</a></p>${sections.join("\n<hr/>\n")}<hr/><p style="color:#888;font-size:12px">Forgotten Formula PMA Network — automated mail. Bookmark your portal for future access.</p></div>`;
  const subject = `${pmaName} — PMA Formation Documents`;
  const result = await sendEmail(recipient, subject, html);
  return { ok: !!result.success, error: result.error };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function registerPmaPortalRoutes(app: Express) {
  // ============================================================
  //  /api/portal/* — public-facing portal surface
  // ============================================================
  app.get("/api/portal/clinics", async (_req, res) => {
    try {
      const rows = await db.select().from(pmas).orderBy(asc(pmas.name));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to list clinics" });
    }
  });

  // Token minting is gated by two paths (defense-in-depth, plus rate
  // limiting):
  //   1) Caller presents a valid HMAC `invite` signature for this pmaId
  //      (issued at registration or by a trustee via the admin link
  //      endpoint). This lets legitimate clinic owners self-serve their
  //      portal without a trustee login.
  //   2) Caller is a logged-in trustee/admin.
  // Anonymous callers without an invite get 401, which prevents the
  // `/api/portal/clinics` enumeration → mint-token → read pma_members
  // PII bypass that motivated the original lockdown.
  app.get("/api/portal/:pmaId/token", portalTokenRateLimiter, async (req, res, next) => {
    const pmaId = parseInt(req.params.pmaId, 10);
    if (!Number.isFinite(pmaId)) return res.status(400).json({ error: "Invalid pmaId" });
    const invite = req.query.invite;
    if (typeof invite === "string" && validatePortalInvite(pmaId, invite)) {
      return res.json({ token: generatePortalToken(pmaId), expiresInMs: PORTAL_TOKEN_MAX_AGE_MS });
    }
    return requireRole("trustee", "admin")(req, res, () => {
      res.json({ token: generatePortalToken(pmaId), expiresInMs: PORTAL_TOKEN_MAX_AGE_MS });
    });
  });

  // Portal detail endpoint: gated to either a valid portal token for this
  // pmaId or an authenticated trustee/admin. Previously public — that
  // leaked member PII (name/email/phone from `pma_members`) to anyone who
  // could enumerate clinic IDs. Public read is preserved via the
  // narrower `/api/portal/:pmaId/documents` structured-docs endpoint.
  app.get("/api/portal/:pmaId", portalWriteGate(), async (req, res) => {
    const pmaId = parseInt(req.params.pmaId, 10);
    if (!Number.isFinite(pmaId)) return res.status(400).json({ error: "Invalid pmaId" });
    try {
      const rows = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (rows.length === 0) return res.status(404).json({ error: "PMA not found" });
      const docs = await db.select().from(pmaDocuments).where(eq(pmaDocuments.pmaId, pmaId));
      const members = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, pmaId));
      const steps = await db
        .select()
        .from(pmaFilingSteps)
        .where(eq(pmaFilingSteps.pmaId, pmaId))
        .orderBy(asc(pmaFilingSteps.step));
      res.json({ pma: rows[0], documents: docs, members, filingSteps: steps });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load PMA" });
    }
  });

  // Structured documents-by-type for the portal UI.
  app.get("/api/portal/:pmaId/documents", async (req, res) => {
    const pmaId = parseInt(req.params.pmaId, 10);
    if (!Number.isFinite(pmaId)) return res.status(400).json({ error: "Invalid pmaId" });
    try {
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const docs = await db.select().from(pmaDocuments).where(eq(pmaDocuments.pmaId, pmaId));
      const byType: Record<string, string | null> = {
        articles: null,
        bylaws: null,
        memberContract: null,
        networkAgreement: null,
        stateAddendum: null,
      };
      for (const d of docs) {
        if (d.type in byType) byType[d.type] = d.content || null;
      }
      // Fall back to any older articles/bylaws stored on the PMA row directly.
      const fromRowArticles = jsonbToString(pma.articlesOfAssociation);
      const fromRowBylaws = jsonbToString(pma.bylaws);
      res.json({
        clinicName: pma.name,
        articles: byType.articles || fromRowArticles,
        bylaws: byType.bylaws || fromRowBylaws,
        memberContract: byType.memberContract,
        networkAgreement: byType.networkAgreement,
        stateAddendum: byType.stateAddendum,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load documents" });
    }
  });

  // ============================================================
  //  /api/pma-portal/wizard/* — typed start/step/submit contract
  //  Mirrors and persists each wizard step to pma_filing_steps.
  // ============================================================
  const WIZARD_STEPS: Array<{ step: number; name: string; description: string }> = [
    { step: 1, name: "Clinic Info", description: "Clinic identity, state, address, and practice type" },
    { step: 2, name: "Officers", description: "Principal officer plus any additional trustees" },
    { step: 3, name: "Governance", description: "Meeting cadence, voting, and member admission rules" },
    { step: 4, name: "Documents", description: "Generate Articles, Bylaws, Member Contract, Network Agreement" },
    { step: 5, name: "EIN Filing", description: "Capture EIN and mark documents filed" },
  ];

  const wizardStartSchema = z.object({
    pmaId: z.union([z.number(), z.string()]).optional(),
    clinicName: z.string().min(1).optional(),
    state: z.string().min(1).optional(),
    city: z.string().optional(),
    parentId: z.union([z.number(), z.string()]).optional(),
    invite: z.string().optional(),
  });
  const wizardStepSchema = z.object({
    pmaId: z.union([z.number(), z.string()]),
    step: z.number().int().min(1).max(5),
    formData: z.record(z.unknown()).optional(),
    notes: z.string().optional(),
    status: z.enum(["pending", "in_progress", "completed"]).optional(),
  });
  const wizardSubmitSchema = z.object({
    pmaId: z.union([z.number(), z.string()]),
    ein: z.string().regex(/^\d{2}-?\d{7}$/).optional(),
  });

  async function ensureFilingSteps(pmaId: number): Promise<void> {
    const existing = await db.select().from(pmaFilingSteps).where(eq(pmaFilingSteps.pmaId, pmaId));
    if (existing.length >= WIZARD_STEPS.length) return;
    const have = new Set(existing.map(s => s.step));
    const toInsert = WIZARD_STEPS.filter(s => !have.has(s.step)).map(s => ({
      pmaId,
      step: s.step,
      name: s.name,
      description: s.description,
      status: "pending" as const,
    }));
    if (toInsert.length > 0) await db.insert(pmaFilingSteps).values(toInsert);
  }

  // wizard/start has two distinct modes:
  //   1. CREATE new PMA (no pmaId in body): public, returns a fresh
  //      portal token + invite for the newly created clinic only.
  //   2. RESUME existing PMA (pmaId in body): gated — caller must present
  //      a valid invite (header `x-portal-invite`, query `?invite=`, or
  //      body `invite`) for that pmaId, OR a trustee/admin session.
  //      Without proof of ownership we never re-issue a write token for
  //      another clinic's pmaId.
  app.post("/api/pma-portal/wizard/start", async (req, res) => {
    const parsed = wizardStartSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payload", details: parsed.error.flatten() });
    try {
      const isResume = parsed.data.pmaId != null;
      if (isResume) {
        const requestedPmaId = Number(parsed.data.pmaId);
        const inviteCandidate =
          parsed.data.invite ||
          (typeof req.query.invite === "string" ? req.query.invite : "") ||
          req.header("x-portal-invite") ||
          "";
        const inviteOk = validatePortalInvite(requestedPmaId, inviteCandidate);
        if (!inviteOk) {
          return new Promise<void>((resolve) => {
            requireRole("trustee", "admin")(req, res, async () => {
              await respondResume(requestedPmaId);
              resolve();
            });
          });
        }
        return respondResume(requestedPmaId);
      }

      // Create-new path (public, but only mints a token for the new id).
      if (!parsed.data.clinicName || !parsed.data.state) {
        return res.status(400).json({ error: "clinicName and state are required when pmaId is not provided" });
      }
      const [created] = await db.insert(pmas).values({
        name: parsed.data.clinicName,
        state: parsed.data.state,
        city: parsed.data.city || null,
        parentId: parsed.data.parentId != null ? Number(parsed.data.parentId) : null,
        entityType: "Unincorporated Association",
        status: "draft",
      }).returning();
      await ensureFilingSteps(created.id);
      const steps = await db.select().from(pmaFilingSteps).where(eq(pmaFilingSteps.pmaId, created.id)).orderBy(asc(pmaFilingSteps.step));
      return res.json({
        pma: created,
        pmaId: created.id,
        filingSteps: steps,
        portalToken: generatePortalToken(created.id),
        token: generatePortalToken(created.id),
        invite: generatePortalInvite(created.id),
      });

      async function respondResume(pmaId: number): Promise<void> {
        const [exists] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
        if (!exists) {
          res.status(404).json({ error: "PMA not found" });
          return;
        }
        await ensureFilingSteps(pmaId);
        const steps = await db.select().from(pmaFilingSteps).where(eq(pmaFilingSteps.pmaId, pmaId)).orderBy(asc(pmaFilingSteps.step));
        const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
        res.json({
          pma,
          pmaId,
          filingSteps: steps,
          portalToken: generatePortalToken(pmaId),
          token: generatePortalToken(pmaId),
          invite: generatePortalInvite(pmaId),
        });
      }
    } catch (err) {
      const e = err as Error;
      console.error("[PMA Portal] wizard/start:", e.message);
      res.status(500).json({ error: e.message || "Failed to start wizard" });
    }
  });

  app.post("/api/pma-portal/wizard/step", portalWriteGate(), async (req, res) => {
    const parsed = wizardStepSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payload", details: parsed.error.flatten() });
    try {
      const pmaId = Number(parsed.data.pmaId);
      const stepNum = parsed.data.step;
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      await ensureFilingSteps(pmaId);

      // Merge formData onto pmas.portalFormData and bump the wizard cursor.
      if (parsed.data.formData) {
        const merged = {
          ...((pma.portalFormData as Record<string, unknown> | null) || {}),
          ...parsed.data.formData,
          _currentStep: stepNum,
        };
        await db.update(pmas).set({ portalFormData: merged, updatedAt: new Date() }).where(eq(pmas.id, pmaId));
      }

      // Update the corresponding pma_filing_steps row.
      const status = parsed.data.status ?? "completed";
      const completedAt = status === "completed" ? new Date() : null;
      const [stepRow] = await db.select().from(pmaFilingSteps)
        .where(and(eq(pmaFilingSteps.pmaId, pmaId), eq(pmaFilingSteps.step, stepNum)));
      if (stepRow) {
        await db.update(pmaFilingSteps).set({
          status,
          completedAt,
          notes: parsed.data.notes ?? stepRow.notes,
        }).where(eq(pmaFilingSteps.id, stepRow.id));
      }

      const steps = await db.select().from(pmaFilingSteps)
        .where(eq(pmaFilingSteps.pmaId, pmaId)).orderBy(asc(pmaFilingSteps.step));
      res.json({ success: true, step: stepNum, status, filingSteps: steps });
    } catch (err) {
      const e = err as Error;
      console.error("[PMA Portal] wizard/step:", e.message);
      res.status(500).json({ error: e.message || "Failed to save wizard step" });
    }
  });

  app.post("/api/pma-portal/wizard/submit", portalWriteGate(), async (req, res) => {
    const parsed = wizardSubmitSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid payload", details: parsed.error.flatten() });
    try {
      const pmaId = Number(parsed.data.pmaId);
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      await ensureFilingSteps(pmaId);
      const updates: Record<string, unknown> = {
        documentsFiledAt: new Date(),
        status: "submitted",
        updatedAt: new Date(),
      };
      if (parsed.data.ein) {
        const cleaned = parsed.data.ein.includes("-") ? parsed.data.ein : `${parsed.data.ein.slice(0, 2)}-${parsed.data.ein.slice(2)}`;
        updates.ein = cleaned;
      }
      const [updated] = await db.update(pmas).set(updates).where(eq(pmas.id, pmaId)).returning();
      // Mark all wizard steps complete.
      const allSteps = await db.select().from(pmaFilingSteps).where(eq(pmaFilingSteps.pmaId, pmaId));
      for (const s of allSteps) {
        if (s.status !== "completed") {
          await db.update(pmaFilingSteps).set({ status: "completed", completedAt: new Date() }).where(eq(pmaFilingSteps.id, s.id));
        }
      }
      const steps = await db.select().from(pmaFilingSteps)
        .where(eq(pmaFilingSteps.pmaId, pmaId)).orderBy(asc(pmaFilingSteps.step));
      res.json({ success: true, pma: updated, filingSteps: steps });
    } catch (err) {
      const e = err as Error;
      console.error("[PMA Portal] wizard/submit:", e.message);
      res.status(500).json({ error: e.message || "Failed to submit wizard" });
    }
  });

  // ---------- Wizard write endpoints (portal token OR auth) ----------

  // Register a brand-new clinic PMA from the portal landing page.
  app.post("/api/portal/register-clinic", portalRegisterRateLimiter, async (req, res) => {
    try {
      const { name, state, city, parentId } = req.body || {};
      if (!name || !state) return res.status(400).json({ error: "name and state are required" });
      const [created] = await db.insert(pmas).values({
        name: String(name),
        state: String(state),
        city: city ? String(city) : null,
        parentId: parentId ? Number(parentId) : null,
        entityType: "Unincorporated Association",
        status: "draft",
      }).returning();
      res.json({
        pma: created,
        pmaId: created.id,
        portalToken: generatePortalToken(created.id),
        token: generatePortalToken(created.id),
        invite: generatePortalInvite(created.id),
      });
    } catch (err: any) {
      console.error("[PMA Portal] register-clinic:", err.message);
      res.status(500).json({ error: err?.message || "Failed to register clinic" });
    }
  });

  app.post("/api/portal/save-ein", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const ein = String(req.body?.ein || "").trim();
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      if (!/^\d{2}-?\d{7}$/.test(ein)) {
        return res.status(400).json({ error: "EIN must be in the format XX-XXXXXXX" });
      }
      const cleaned = ein.includes("-") ? ein : `${ein.slice(0, 2)}-${ein.slice(2)}`;
      await db.update(pmas).set({ ein: cleaned, updatedAt: new Date() }).where(eq(pmas.id, pmaId));
      res.json({ success: true, ein: cleaned });
    } catch (err: any) {
      console.error("[PMA Portal] save-ein:", err.message);
      res.status(500).json({ error: err?.message || "Failed to save EIN" });
    }
  });

  app.post("/api/portal/save-progress", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const { formData, currentStep } = req.body || {};
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [existing] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!existing) return res.status(404).json({ error: "PMA not found" });
      const merged = {
        ...(existing.portalFormData as Record<string, unknown> | null || {}),
        ...(formData || {}),
        ...(currentStep ? { _currentStep: currentStep } : {}),
      };
      const updates: any = { portalFormData: merged, updatedAt: new Date() };
      if (formData?.clinicState) updates.state = formData.clinicState;
      if (formData?.clinicCity) updates.city = formData.clinicCity;
      if (formData?.clinicType) updates.clinicType = formData.clinicType;
      if (formData?.clinicServices) updates.clinicServices = formData.clinicServices;
      if (formData?.clinicModalities) updates.clinicModalities = formData.clinicModalities;
      if (formData?.parentSupport) updates.parentSupport = formData.parentSupport;
      if (formData?.customPmaName && formData.wantsDifferentPmaName === "yes") {
        updates.name = formData.customPmaName;
      }
      await db.update(pmas).set(updates).where(eq(pmas.id, pmaId));
      res.json({ success: true });
    } catch (err: any) {
      console.error("[PMA Portal] save-progress:", err.message);
      res.status(500).json({ error: err?.message || "Failed to save progress" });
    }
  });

  app.post("/api/portal/mark-documents-filed", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      await db.update(pmas).set({ documentsFiledAt: new Date(), updatedAt: new Date() }).where(eq(pmas.id, pmaId));
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to mark documents filed" });
    }
  });

  app.post("/api/portal/generate-documents", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const formData = req.body?.formData || {};
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const members = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, pmaId));
      const clinicData = buildClinicData(pma, members, formData);

      let articles: string | null = null;
      let bylaws: string | null = null;
      const errors: string[] = [];

      try {
        articles = await generateArticlesOfAssociation(clinicData);
      } catch (err: any) {
        console.error("[PMA Portal] generate articles failed:", err.message);
        errors.push(`Articles: ${err.message}`);
      }
      try {
        bylaws = await generateBylaws(clinicData);
      } catch (err: any) {
        console.error("[PMA Portal] generate bylaws failed:", err.message);
        errors.push(`Bylaws: ${err.message}`);
      }

      // Persist whatever we got — both as PMA row JSONB and as pma_documents rows.
      const rowUpdates: any = { updatedAt: new Date() };
      if (articles) rowUpdates.articlesOfAssociation = articles;
      if (bylaws) rowUpdates.bylaws = bylaws;
      if (articles || bylaws) {
        await db.update(pmas).set(rowUpdates).where(eq(pmas.id, pmaId));
      }
      if (articles) {
        await upsertPmaDocument(pmaId, "articles", `Articles of Association — ${clinicData.pmaName}`, articles);
      }
      if (bylaws) {
        await upsertPmaDocument(pmaId, "bylaws", `Bylaws — ${clinicData.pmaName}`, bylaws);
      }

      // Fire auto-email (best-effort) when both core docs are present.
      if (articles && bylaws) {
        const recipient = formData?.principalOfficerEmail;
        if (recipient) {
          emailFormationDocs(pmaId, clinicData.pmaName, recipient, { articles, bylaws })
            .then(r => {
              if (r.ok) console.log(`[PMA Portal] Auto-emailed Articles+Bylaws to ${recipient} for PMA ${pmaId}`);
              else console.warn(`[PMA Portal] Auto-email failed for PMA ${pmaId}: ${r.error}`);
            })
            .catch(err => console.warn(`[PMA Portal] Auto-email error for PMA ${pmaId}: ${err.message}`));
        }
      }

      const partial = !(articles && bylaws);
      const message = partial
        ? `Generated ${[articles ? "Articles" : null, bylaws ? "Bylaws" : null].filter(Boolean).join(" and ") || "no documents"}. ${errors.join(" ")}`.trim()
        : undefined;

      res.json({ articles, bylaws, partial, message });
    } catch (err: any) {
      console.error("[PMA Portal] generate-documents:", err.message);
      res.status(500).json({ error: err?.message || "Failed to generate documents" });
    }
  });

  app.post("/api/portal/generate-member-contract", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const customPmaName = req.body?.customPmaName;
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const members = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, pmaId));
      const clinicData = buildClinicData(pma, members, pma.portalFormData || {});
      if (customPmaName) clinicData.pmaName = customPmaName;
      const content = generateUnifiedMembershipContract(clinicData);
      await upsertPmaDocument(
        pmaId,
        "memberContract",
        `Unified Membership Contract (FFPMA-UMC-2.0) — ${clinicData.pmaName}`,
        content,
      );
      res.json({ content });
    } catch (err: any) {
      console.error("[PMA Portal] generate-member-contract:", err.message);
      res.status(500).json({ error: err?.message || "Failed to generate member contract" });
    }
  });

  app.post("/api/portal/generate-network-agreement", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const { officerName, officerTitle } = req.body || {};
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const members = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, pmaId));
      const fd = (pma.portalFormData as Record<string, unknown> | null) || {};
      const clinicData = buildClinicData(pma, members, {
        ...fd,
        principalOfficerName: officerName || fd.principalOfficerName,
        principalOfficerTitle: officerTitle || fd.principalOfficerTitle,
      });
      const content = generateNetworkAffiliationAgreement(clinicData);
      await upsertPmaDocument(
        pmaId,
        "networkAgreement",
        `Network Affiliation Agreement (FFPMA-NAA-1.0) — ${clinicData.pmaName}`,
        content,
      );
      res.json({ content });
    } catch (err: any) {
      console.error("[PMA Portal] generate-network-agreement:", err.message);
      res.status(500).json({ error: err?.message || "Failed to generate network agreement" });
    }
  });

  app.post("/api/portal/generate-member-contract-addendum", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const clinicState = String(req.body?.clinicState || "").trim();
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      if (!clinicState) return res.status(400).json({ error: "clinicState required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const fd = (pma.portalFormData as Record<string, unknown> | null) || {};
      const pmaName = (fd.customPmaName as string | undefined) || pma.name;
      const out = generateStateAddendum(clinicState, pmaName);
      await upsertPmaDocument(pmaId, "stateAddendum", `${out.state} State Addendum (${out.version}) — ${pmaName}`, out.content);
      res.json(out);
    } catch (err: any) {
      console.error("[PMA Portal] generate-state-addendum:", err.message);
      res.status(500).json({ error: err?.message || "Failed to generate addendum" });
    }
  });

  app.post("/api/portal/accept-network-agreement", portalWriteGate(), async (req, res) => {
    try {
      const pmaId = pickPmaId(req);
      const { officerName, officerTitle, agreedAt } = req.body || {};
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const [doc] = await db
        .select()
        .from(pmaDocuments)
        .where(and(eq(pmaDocuments.pmaId, pmaId), eq(pmaDocuments.type, "networkAgreement")));
      let updatedContent = doc?.content || "";
      if (updatedContent) {
        const acceptanceBlock = `\n\n---\nELECTRONIC ACCEPTANCE\nAccepted by: ${officerName || ""} (${officerTitle || "Trustee"})\nAccepted at: ${agreedAt || new Date().toISOString()}\nPMA: ${pma.name}\n`;
        updatedContent = `${updatedContent}${acceptanceBlock}`;
        await db.update(pmaDocuments).set({ content: updatedContent, updatedAt: new Date() }).where(eq(pmaDocuments.id, doc.id));
      }
      const fd = (pma.portalFormData as Record<string, unknown> | null) || {};
      await db.update(pmas).set({
        portalFormData: { ...fd, networkAgreementAccepted: true, networkAgreementAcceptedAt: agreedAt || new Date().toISOString() },
        updatedAt: new Date(),
      }).where(eq(pmas.id, pmaId));
      res.json({ updatedContent });
    } catch (err: any) {
      console.error("[PMA Portal] accept-network-agreement:", err.message);
      res.status(500).json({ error: err?.message || "Failed to accept network agreement" });
    }
  });

  // Email-documents — frontend hits both shapes.
  const emailHandler = async (req: Request, res: Response) => {
    try {
      const pmaId = pickPmaId(req);
      if (!pmaId) return res.status(400).json({ error: "pmaId required" });
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, pmaId));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const docs = await db.select().from(pmaDocuments).where(eq(pmaDocuments.pmaId, pmaId));
      const byType: Record<string, string | undefined> = {};
      for (const d of docs) byType[d.type] = d.content || undefined;
      const fd = (pma.portalFormData as Record<string, unknown> | null) || {};
      const bodyEmail = (req.body as { email?: unknown } | undefined)?.email;
      const recipient = (typeof bodyEmail === "string" && bodyEmail.trim()) || (fd.principalOfficerEmail as string | undefined);
      if (!recipient) return res.status(400).json({ error: "No recipient email — provide an `email` field or set the principal officer email." });
      const r = await emailFormationDocs(pmaId, (fd.customPmaName as string | undefined) || pma.name, String(recipient), {
        articles: byType.articles,
        bylaws: byType.bylaws,
        memberContract: byType.memberContract,
        networkAgreement: byType.networkAgreement,
        stateAddendum: byType.stateAddendum,
      });
      if (!r.ok) return res.status(500).json({ error: r.error || "Failed to send email" });
      res.json({ success: true, message: `Documents sent to ${recipient}` });
    } catch (err: any) {
      console.error("[PMA Portal] email-documents:", err.message);
      res.status(500).json({ error: err?.message || "Failed to email documents" });
    }
  };
  app.post("/api/portal/email-documents", portalEmailRateLimiter, portalWriteGate(), emailHandler);
  app.post("/api/portal/:pmaId/email-documents", portalEmailRateLimiter, portalWriteGate(), emailHandler);

  // ============================================================
  //  /api/pmas — read-mostly + trustee writes
  // ============================================================
  app.get("/api/pmas", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await db.select().from(pmas).orderBy(desc(pmas.createdAt));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to list pmas" });
    }
  });

  app.get("/api/pmas/:id", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const rows = await db.select().from(pmas).where(eq(pmas.id, id));
      if (rows.length === 0) return res.status(404).json({ error: "PMA not found" });
      res.json(rows[0]);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load PMA" });
    }
  });

  app.get("/api/pmas/:id/documents", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const docs = await db.select().from(pmaDocuments).where(eq(pmaDocuments.pmaId, id));
      res.json(docs);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load documents" });
    }
  });

  app.get("/api/pmas/:id/members", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const rows = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, id));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load members" });
    }
  });

  app.get("/api/pmas/:id/filing-steps", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const steps = await db
        .select()
        .from(pmaFilingSteps)
        .where(eq(pmaFilingSteps.pmaId, id))
        .orderBy(asc(pmaFilingSteps.step));
      res.json(steps);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load filing steps" });
    }
  });

  app.post("/api/pmas", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { name, state, city, parentId, entityType, status, ein, isExistingPma, existingPmaName, existingPmaEin } = req.body || {};
      if (!name || !state) return res.status(400).json({ error: "name and state are required" });
      const [created] = await db.insert(pmas).values({
        name: String(name),
        state: String(state),
        city: city ? String(city) : null,
        parentId: parentId ? Number(parentId) : null,
        entityType: entityType || "Unincorporated Association",
        status: status || "draft",
        ein: ein || null,
        isExistingPma: !!isExistingPma,
        existingPmaName: existingPmaName || null,
        existingPmaEin: existingPmaEin || null,
      }).returning();
      res.json(created);
    } catch (err: any) {
      console.error("[PMA] POST /api/pmas:", err.message);
      res.status(500).json({ error: err?.message || "Failed to create PMA" });
    }
  });

  app.patch("/api/pmas/:id", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const allowed: (keyof typeof pmas.$inferInsert)[] = [
        "name", "state", "city", "ein", "entityType", "status",
        "isExistingPma", "existingPmaName", "existingPmaEin",
        "clinicType", "clinicServices", "clinicModalities", "parentSupport",
        "form8832Filed", "form8832Date", "form1120Filed", "form1120Date", "taxYear",
      ];
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      const body = (req.body ?? {}) as Record<string, unknown>;
      for (const k of allowed) {
        if (k in body) updates[k] = body[k];
      }
      if (Object.keys(updates).length === 1) return res.status(400).json({ error: "No valid fields to update" });
      const [updated] = await db.update(pmas).set(updates).where(eq(pmas.id, id)).returning();
      if (!updated) return res.status(404).json({ error: "PMA not found" });
      res.json(updated);
    } catch (err: any) {
      console.error("[PMA] PATCH /api/pmas/:id:", err.message);
      res.status(500).json({ error: err?.message || "Failed to update PMA" });
    }
  });

  app.post("/api/pmas/:id/generate-document", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const { documentType } = req.body || {};
      const [pma] = await db.select().from(pmas).where(eq(pmas.id, id));
      if (!pma) return res.status(404).json({ error: "PMA not found" });
      const members = await db.select().from(pmaMembers).where(eq(pmaMembers.pmaId, id));
      const clinicData = buildClinicData(pma, members, pma.portalFormData || {});
      let content = "";
      let title = "";
      switch (documentType) {
        case "articles":
          content = await generateArticlesOfAssociation(clinicData);
          title = `Articles of Association — ${clinicData.pmaName}`;
          await db.update(pmas).set({ articlesOfAssociation: content, updatedAt: new Date() }).where(eq(pmas.id, id));
          break;
        case "bylaws":
          content = await generateBylaws(clinicData);
          title = `Bylaws — ${clinicData.pmaName}`;
          await db.update(pmas).set({ bylaws: content, updatedAt: new Date() }).where(eq(pmas.id, id));
          break;
        case "memberContract":
          content = generateUnifiedMembershipContract(clinicData);
          title = `Unified Membership Contract — ${clinicData.pmaName}`;
          break;
        case "networkAgreement":
          content = generateNetworkAffiliationAgreement(clinicData);
          title = `Network Affiliation Agreement — ${clinicData.pmaName}`;
          break;
        default:
          return res.status(400).json({ error: "documentType must be one of: articles, bylaws, memberContract, networkAgreement" });
      }
      await upsertPmaDocument(id, documentType, title, content);
      res.json({ documentType, content, title });
    } catch (err: any) {
      console.error("[PMA] generate-document:", err.message);
      res.status(500).json({ error: err?.message || "Failed to generate document" });
    }
  });

  // ============================================================
  //  /api/onboarding/clinic + /api/members — Onboarding page
  // ============================================================
  app.get("/api/members", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await db.select().from(pmaMembers).orderBy(desc(pmaMembers.createdAt));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to list members" });
    }
  });

  app.post("/api/onboarding/clinic", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { clinicName, state, city, members, onboardedBy } = req.body || {};
      if (!clinicName || !state || !Array.isArray(members) || members.length === 0) {
        return res.status(400).json({ error: "clinicName, state, and at least one member are required" });
      }
      // Find / create the parent FF PMA.
      let parent = (await db.select().from(pmas).where(eq(pmas.name, "Forgotten Formula PMA")))[0];
      if (!parent) {
        [parent] = await db.insert(pmas).values({
          name: "Forgotten Formula PMA",
          state: "Texas",
          status: "active",
          entityType: "Unincorporated Association",
        }).returning();
      }
      const [child] = await db.insert(pmas).values({
        name: String(clinicName),
        state: String(state),
        city: city ? String(city) : null,
        parentId: parent.id,
        entityType: "Unincorporated Association",
        status: "draft",
      }).returning();

      const validMembers = members.filter((m: any) => m && m.name);
      const share = (100 / validMembers.length).toFixed(2);
      const insertedMembers = await db.insert(pmaMembers).values(
        validMembers.map((m: any) => ({
          pmaId: child.id,
          name: String(m.name),
          email: m.email || null,
          phone: m.phone || null,
          role: m.role || "Member",
          practiceType: m.practiceType || null,
          sharePercentage: share,
          status: "pending",
          onboardedBy: onboardedBy || null,
        }))
      ).returning();

      res.json({
        pma: child,
        members: insertedMembers,
        message: `${child.name} created with ${insertedMembers.length} member${insertedMembers.length !== 1 ? "s" : ""} @ ${share}% each`,
        portalToken: generatePortalToken(child.id),
      });
    } catch (err: any) {
      console.error("[PMA] /api/onboarding/clinic:", err.message);
      res.status(500).json({ error: err?.message || "Failed to onboard clinic" });
    }
  });

  // ============================================================
  //  /api/admin/* — trustee / admin
  // ============================================================
  // Returns the invite signature for a given pmaId so trustees/admins can
  // share a self-authenticating portal URL with the legitimate clinic owner.
  app.get("/api/admin/pmas/:id/portal-link", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    const [pma] = await db.select().from(pmas).where(eq(pmas.id, id));
    if (!pma) return res.status(404).json({ error: "PMA not found" });
    res.json({ pmaId: id, invite: generatePortalInvite(id) });
  });

  app.get("/api/admin/messages", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await db.select().from(pmaContactMessages).orderBy(desc(pmaContactMessages.createdAt));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load messages" });
    }
  });

  app.get("/api/admin/document-submissions", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await db.select().from(pmaDocumentSubmissions).orderBy(desc(pmaDocumentSubmissions.submittedAt));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load submissions" });
    }
  });

  app.post("/api/admin/approve-filing", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { pmaId, approvedBy } = req.body || {};
      const id = parseInt(String(pmaId), 10);
      if (!Number.isFinite(id)) return res.status(400).json({ error: "pmaId required" });
      const [updated] = await db.update(pmas).set({
        adminApproved: true,
        adminApprovedAt: new Date(),
        adminApprovedBy: actorEmail(req, approvedBy),
        status: "approved",
        updatedAt: new Date(),
      }).where(eq(pmas.id, id)).returning();
      if (!updated) return res.status(404).json({ error: "PMA not found" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to approve filing" });
    }
  });

  app.post("/api/admin/revoke-approval", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { pmaId } = req.body || {};
      const id = parseInt(String(pmaId), 10);
      if (!Number.isFinite(id)) return res.status(400).json({ error: "pmaId required" });
      const [updated] = await db.update(pmas).set({
        adminApproved: false,
        adminApprovedAt: null,
        adminApprovedBy: null,
        status: "draft",
        updatedAt: new Date(),
      }).where(eq(pmas.id, id)).returning();
      if (!updated) return res.status(404).json({ error: "PMA not found" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to revoke approval" });
    }
  });

  app.post("/api/admin/rename-pma/:id", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const { name } = req.body || {};
      if (!name || typeof name !== "string") return res.status(400).json({ error: "name required" });
      const [updated] = await db.update(pmas).set({ name, updatedAt: new Date() }).where(eq(pmas.id, id)).returning();
      if (!updated) return res.status(404).json({ error: "PMA not found" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to rename PMA" });
    }
  });

  app.post("/api/admin/messages/:id/reply", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const { reply, repliedBy } = req.body || {};
      if (!reply) return res.status(400).json({ error: "reply required" });
      const [msg] = await db.select().from(pmaContactMessages).where(eq(pmaContactMessages.id, id));
      if (!msg) return res.status(404).json({ error: "Message not found" });
      let emailSent = false;
      try {
        const r = await sendEmail(msg.senderEmail, `Re: ${msg.subject}`, `<p>${escapeHtml(reply)}</p>`);
        emailSent = !!r.success;
      } catch (err: any) {
        console.warn("[PMA Admin] reply email failed:", err.message);
      }
      const [updated] = await db.update(pmaContactMessages).set({
        adminReply: reply,
        repliedAt: new Date(),
        repliedBy: actorEmail(req, repliedBy),
        status: "replied",
        emailNotificationSent: emailSent,
      }).where(eq(pmaContactMessages.id, id)).returning();
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to reply" });
    }
  });

  app.post("/api/admin/document-submissions/:id/review", requireRole("trustee", "admin"), async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid id" });
    try {
      const { status, adminNotes, reviewedBy } = req.body || {};
      if (!status) return res.status(400).json({ error: "status required" });
      const [updated] = await db.update(pmaDocumentSubmissions).set({
        status,
        adminNotes: adminNotes ?? null,
        reviewedBy: actorEmail(req, reviewedBy),
        reviewedAt: new Date(),
      }).where(eq(pmaDocumentSubmissions.id, id)).returning();
      if (!updated) return res.status(404).json({ error: "Submission not found" });
      res.json(updated);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to review submission" });
    }
  });

  // ============================================================
  //  /api/agent — trustee / admin
  // ============================================================
  app.get("/api/agent/tasks", requireRole("trustee", "admin"), async (_req, res) => {
    res.json(AUTOMATION_TASKS);
  });

  app.get("/api/agent/drive-files", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await db.select().from(pmaDriveFiles).orderBy(desc(pmaDriveFiles.syncedAt));
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to load drive files" });
    }
  });

  // List PMA Defender conversations.
  app.get("/api/agent/conversations", requireRole("trustee", "admin"), async (_req, res) => {
    try {
      const rows = await listConversations();
      res.json(rows);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to list conversations" });
    }
  });

  app.get(
    "/api/agent/conversations/:id",
    requireRole("trustee", "admin"),
    async (req, res) => {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid conversation id" });
      try {
        const result = await getConversation(id);
        if (!result) return res.status(404).json({ error: "Conversation not found" });
        res.json(result);
      } catch (err: any) {
        res.status(500).json({ error: err?.message || "Failed to load conversation" });
      }
    },
  );

  // Synchronous document generation (Tasks tab in PmaAgent.tsx).
  app.post("/api/agent/generate", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { documentType, pmaId } = req.body || {};
      if (!documentType) return res.status(400).json({ error: "documentType required" });
      const id = pmaId ? parseInt(String(pmaId), 10) : null;
      const data = id && Number.isFinite(id)
        ? await loadClinicPMAData(id)
        : sampleClinicPMAData();
      if (!data) return res.status(404).json({ error: "PMA not found" });
      const out = await generateDocumentByType(String(documentType), data);
      res.json({ content: `# ${out.title}\n\n${out.content}` });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to generate document" });
    }
  });

  // Document analysis (Files tab).
  app.post("/api/agent/analyze", requireRole("trustee", "admin"), async (req, res) => {
    try {
      const { fileId, analysisType, content } = req.body || {};
      let documentText = String(content || "");
      if (!documentText && fileId) {
        const idNum = parseInt(String(fileId), 10);
        if (Number.isFinite(idNum)) {
          const rows = await db
            .select()
            .from(pmaDriveFiles)
            .where(eq(pmaDriveFiles.id, idNum));
          documentText = rows[0]?.content || "";
        }
      }
      if (!documentText) {
        return res.status(400).json({ error: "Provide either content or a fileId with extracted text." });
      }
      const analysis = await analyzeDocument(documentText, String(analysisType || "compliance"));
      res.json({ analysis });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Failed to analyze document" });
    }
  });

  // Streaming PMA Defender chat (SSE).
  // Also exposed at /api/portal/ai-chat as an alias for the member-facing
  // portal frontend, which historically called that path.
  const chatHandler = async (req: Request, res: Response) => {
    try {
      const { message, pmaId, conversationId } = req.body || {};
      const userMessage = String(message || "").trim();
      if (!userMessage) return res.status(400).json({ error: "message required" });

      // Load (or create) conversation + history.
      let convId: number;
      let history: PmaChatTurn[] = [];
      if (conversationId) {
        const existing = await getConversation(parseInt(String(conversationId), 10));
        if (!existing) return res.status(404).json({ error: "Conversation not found" });
        convId = existing.conversation.id;
        history = existing.messages.map((m) => ({
          role: (m.role === "assistant" ? "assistant" : m.role === "system" ? "system" : "user") as PmaChatTurn["role"],
          content: m.content,
        }));
      } else {
        const created = await createConversation(userMessage);
        convId = created.id;
      }

      await appendMessage(convId, "user", userMessage);
      history.push({ role: "user", content: userMessage });

      // Optional clinic context.
      let context: string | undefined;
      if (pmaId) {
        const idNum = parseInt(String(pmaId), 10);
        if (Number.isFinite(idNum)) {
          const data = await loadClinicPMAData(idNum);
          if (data) {
            context = `PMA: ${data.pmaName}\nClinic: ${data.clinicName}\nState: ${data.state}\nCity: ${data.city}\nPractice: ${data.practiceType}\nOfficers: ${data
              .officers.map((o) => `${o.fullName} (${o.role})`)
              .join(", ") || "n/a"}`;
          }
        }
      }

      // SSE headers.
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders?.();
      res.write(`data: ${JSON.stringify({ conversationId: convId })}\n\n`);

      let assembled = "";
      try {
        const gen = streamPmaDefenderChat(history, context);
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { value, done } = await gen.next();
          if (done) break;
          assembled += value;
          res.write(`data: ${JSON.stringify({ content: value })}\n\n`);
        }
      } catch (err: any) {
        const msg = `\n\n[PMA Defender hit a temporary error: ${err?.message || err}]`;
        assembled += msg;
        res.write(`data: ${JSON.stringify({ content: msg })}\n\n`);
      }

      if (assembled.trim()) {
        try {
          await appendMessage(convId, "assistant", assembled);
        } catch (err) {
          console.warn("[pma-agent] failed to persist assistant message", err);
        }
      }
      res.write("data: [DONE]\n\n");
      res.end();
    } catch (err: any) {
      if (!res.headersSent) {
        res.status(500).json({ error: err?.message || "Chat failed" });
      } else {
        res.end();
      }
    }
  };
  app.post("/api/agent/chat", requireRole("trustee", "admin"), chatHandler);
  // Member-portal alias — gated by portalWriteGate (valid x-portal-token
  // for the chat's pmaId, or trustee/admin session). Previously open,
  // which let anyone burn LLM spend and probe clinic context by ID.
  app.post("/api/portal/ai-chat", portalWriteGate(), chatHandler);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadClinicPMAData(pmaId: number): Promise<ClinicPMAData | null> {
  const rows = await db.select().from(pmas).where(eq(pmas.id, pmaId));
  if (rows.length === 0) return null;
  const pma = rows[0];
  const portalData = (pma.portalFormData as any) || {};
  const officersFromPortal: Array<{ fullName: string; role: string; email?: string }> =
    Array.isArray(portalData.officers) ? portalData.officers : [];
  return {
    clinicName: portalData.clinicName || pma.name,
    pmaName: pma.name,
    state: pma.state,
    city: pma.city || portalData.city || "",
    address: portalData.address || "",
    practiceType: portalData.practiceType || "Holistic Health",
    officers: officersFromPortal,
    governanceRules: portalData.governanceRules,
  };
}

function sampleClinicPMAData(): ClinicPMAData {
  return {
    clinicName: "Sample Clinic",
    pmaName: "Sample Affiliated Clinic Association",
    state: "Texas",
    city: "Austin",
    address: "100 Main St",
    practiceType: "Holistic Health",
    officers: [
      { fullName: "Trustee Name", role: "Trustee" },
      { fullName: "Secretary Name", role: "Secretary" },
    ],
  };
}
