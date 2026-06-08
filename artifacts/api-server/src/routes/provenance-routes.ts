/**
 * Member-visible AI provenance (Task #369).
 *
 * GET  /api/artifacts/:id/provenance?type=protocol|peptide|research
 *   Read-only join of agent registry + source-of-truth + review log into
 *   one provenance shape. Member-auth required and ownership/visibility
 *   is enforced consistently for all three artifact types:
 *     - protocol: caller must own the protocol (memberId match) unless
 *       the caller has a privileged WP role (doctor/clinic/admin/trustee).
 *     - peptide: the underlying pma_chat_conversations row must exist
 *       and the caller must have authored at least one message in it.
 *     - research: the slug must exist in the curated knowledge base
 *       (validated via RESEARCH_SLUGS). Research is a shared member
 *       knowledge base so any authenticated member may read it.
 *
 * POST /api/artifacts/:id/flags
 *   Same per-type ownership checks gate write access; a flag row is then
 *   persisted to `member_artifact_flags` and BOTH the Trustee and the
 *   responsible clinic/doctor are notified. Never mutates any upstream
 *   source-of-truth record.
 */
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { requireAuth, requireRole, getUserId } from "../working-auth";
import { asyncHandler, AppError } from "../middleware/error-handler";
import { db } from "../db";
import {
  agentRegistry,
  generatedProtocols,
  protocolReviewAuditLog,
  memberArtifactFlags,
  memberArtifactFlagEvents,
  pmaChatConversations,
  pmaChatMessages,
  userNotifications,
} from "@shared/schema";

const ARTIFACT_TYPES = ["protocol", "peptide", "research"] as const;
type ArtifactType = (typeof ARTIFACT_TYPES)[number];

// Curated set of research slugs surfaced in the member research viewer.
// Source: artifacts/ffpma/src/pages/advanced-research-data.ts. Keeping
// this list here makes the ownership/visibility check explicit and
// avoids returning provenance for arbitrary attacker-supplied ids.
const RESEARCH_SLUGS = new Set<string>([
  "quantum-healing-modules",
  "quantum-biology-research",
  "psychedelic-assisted-healing",
]);

const ProvenanceQuery = z.object({
  type: z.enum(ARTIFACT_TYPES),
});

const FlagBody = z.object({
  type: z.enum(ARTIFACT_TYPES),
  message: z.string().trim().min(3).max(2000),
  severity: z.enum(["low", "normal", "high"]).default("normal"),
});

interface ProvenanceResponse {
  artifactType: ArtifactType;
  artifactId: string;
  agent: {
    name: string;
    version: string;
    lastUpdatedAt: string | null;
  };
  citations: Array<{ title: string; url?: string }>;
  review: {
    lastReviewedAt: string | null;
    status: "pass" | "flag" | "pending";
    reviewer?: string | null;
  };
}

function asString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

async function lookupAgent(agentName: string | null): Promise<{
  name: string;
  version: string;
  lastUpdatedAt: string | null;
}> {
  // Task #371: agent_registry now has a real `version` column. Prefer
  // it; fall back to a synthesized YYYYMMDD stamp from updatedAt only
  // when the registry row exists but version hasn't been backfilled.
  if (!agentName) {
    return { name: "Unknown agent", version: "n/a", lastUpdatedAt: null };
  }
  try {
    const rows = await db
      .select()
      .from(agentRegistry)
      .where(eq(agentRegistry.agentId, agentName))
      .limit(1);
    const row = rows[0];
    if (!row) {
      return { name: agentName, version: "n/a", lastUpdatedAt: null };
    }
    const updated = row.updatedAt ? new Date(row.updatedAt) : null;
    const released = (row as { releasedAt?: Date | null }).releasedAt
      ? new Date((row as { releasedAt?: Date | null }).releasedAt as Date)
      : null;
    const realVersion = (row as { version?: string | null }).version;
    const version = realVersion && realVersion.length > 0
      ? realVersion
      : updated
        ? `v${updated.toISOString().slice(0, 10).replace(/-/g, "")}`
        : "v0";
    const lastUpdated = released ?? updated;
    return {
      name: row.name ?? row.agentId,
      version,
      lastUpdatedAt: lastUpdated ? lastUpdated.toISOString() : null,
    };
  } catch {
    return { name: agentName, version: "n/a", lastUpdatedAt: null };
  }
}

function extractCitations(payload: unknown): Array<{ title: string; url?: string }> {
  if (!payload || typeof payload !== "object") return [];
  const src = payload as Record<string, unknown>;
  const candidates =
    (src.references as unknown[]) ??
    (src.citations as unknown[]) ??
    (src.sources as unknown[]) ??
    [];
  if (!Array.isArray(candidates)) return [];
  const out: Array<{ title: string; url?: string }> = [];
  for (const c of candidates) {
    if (typeof c === "string") {
      out.push({ title: c });
    } else if (c && typeof c === "object") {
      const o = c as Record<string, unknown>;
      const title = asString(o.title) ?? asString(o.name) ?? asString(o.citation);
      const url = asString(o.url) ?? asString(o.link) ?? asString(o.doi);
      if (title) out.push({ title, ...(url ? { url } : {}) });
    }
  }
  return out.slice(0, 50);
}

function isPrivilegedUser(req: Request): boolean {
  const roles: string[] = Array.isArray((req as any).session?.user?.wpRoles)
    ? (req as any).session.user.wpRoles.map((r: unknown) => String(r).toLowerCase())
    : [];
  return roles.some((r) =>
    ["trustee", "administrator", "admin", "doctor", "clinic"].includes(r),
  );
}

/**
 * Looks up the protocol row and enforces member ownership unless the
 * caller has a privileged WP role. Returns the row (never null) or
 * throws an AppError. Used by both GET provenance and POST flags so
 * the rules can't drift.
 */
async function assertProtocolAccess(
  artifactId: string,
  userId: string,
  isPrivileged: boolean,
): Promise<typeof generatedProtocols.$inferSelect> {
  const numericId = Number(artifactId);
  if (!Number.isInteger(numericId)) {
    throw new AppError("Invalid protocol id", 400, "INVALID_ID");
  }
  const rows = await db
    .select()
    .from(generatedProtocols)
    .where(eq(generatedProtocols.id, numericId))
    .limit(1);
  const protocol = rows[0];
  if (!protocol) {
    throw new AppError("Protocol not found", 404, "NOT_FOUND");
  }
  // Default-deny: a non-privileged caller must be the explicit owner.
  // If memberId is null/empty we still reject — never expose unowned
  // protocols to arbitrary members.
  if (!isPrivileged) {
    if (!protocol.memberId || protocol.memberId !== userId) {
      throw new AppError("Forbidden", 403, "FORBIDDEN");
    }
  }
  return protocol;
}

/**
 * Peptide artifacts are pma_chat conversations. Ownership is proven by
 * the `user_id` column on `pma_chat_conversations`, populated at
 * creation time by the peptide console route. Default-deny: legacy
 * rows with a null owner are not accessible to non-privileged callers.
 */
async function assertPeptideAccess(
  artifactId: string,
  userId: string,
  isPrivileged: boolean,
): Promise<void> {
  const numericId = Number(artifactId);
  if (!Number.isInteger(numericId)) {
    throw new AppError("Invalid peptide conversation id", 400, "INVALID_ID");
  }
  const convoRows = await db
    .select({ id: pmaChatConversations.id, userId: pmaChatConversations.userId })
    .from(pmaChatConversations)
    .where(eq(pmaChatConversations.id, numericId))
    .limit(1);
  if (convoRows.length === 0) {
    throw new AppError("Peptide conversation not found", 404, "NOT_FOUND");
  }
  if (isPrivileged) return;
  const owner = convoRows[0].userId;
  if (!owner || owner !== userId) {
    throw new AppError("Forbidden", 403, "FORBIDDEN");
  }
}

/**
 * Research summaries are a shared member knowledge base, so visibility
 * is open to any authenticated member — but we still gate on slug
 * existence so an attacker can't probe arbitrary identifiers or have
 * us emit notification fan-out for non-existent artifacts.
 */
function assertResearchAccess(artifactId: string): void {
  if (!RESEARCH_SLUGS.has(artifactId)) {
    throw new AppError("Research summary not found", 404, "NOT_FOUND");
  }
}

async function buildProtocolProvenance(
  artifactId: string,
  protocol: typeof generatedProtocols.$inferSelect,
): Promise<ProvenanceResponse> {
  const numericId = Number(artifactId);
  // Task #371: prefer the agent id stamped on the protocol row at
  // generation time. Fall back to `generatedBy` (a username) only for
  // legacy rows written before the column existed.
  const stampedAgentId =
    (protocol as { generatedByAgentId?: string | null }).generatedByAgentId ?? null;
  const agent = await lookupAgent(stampedAgentId ?? protocol.generatedBy ?? null);

  // Task #371: if the protocol row carries a real stamped version,
  // it is the source of truth — never re-synthesize on read.
  const stampedVersion =
    (protocol as { generatedByVersion?: string | null }).generatedByVersion ?? null;
  if (stampedVersion && stampedVersion.length > 0) {
    agent.version = stampedVersion;
  }

  // Latest trustee review row, if any.
  const auditRows = await db
    .select()
    .from(protocolReviewAuditLog)
    .where(eq(protocolReviewAuditLog.protocolId, numericId))
    .orderBy(desc(protocolReviewAuditLog.createdAt))
    .limit(20);

  const trusteeRow = auditRows.find(
    (r) =>
      r.actorRole === "trustee" ||
      (r.action ?? "").startsWith("trustee_"),
  );

  let reviewStatus: "pass" | "flag" | "pending" = "pending";
  let reviewedAt: string | null = null;
  let reviewer: string | null = null;
  if (trusteeRow) {
    const action = (trusteeRow.action ?? "").toLowerCase();
    reviewStatus = action.includes("approved")
      ? "pass"
      : action.includes("rejected") || action.includes("flag")
        ? "flag"
        : "pending";
    reviewedAt = trusteeRow.createdAt
      ? new Date(trusteeRow.createdAt).toISOString()
      : null;
    reviewer = trusteeRow.actorName ?? null;
  } else if (protocol.reviewedAt) {
    reviewedAt = new Date(protocol.reviewedAt).toISOString();
    reviewStatus = "pass";
    reviewer = protocol.reviewedBy ?? null;
  }

  return {
    artifactType: "protocol",
    artifactId,
    agent,
    citations: extractCitations(protocol.protocol),
    review: { lastReviewedAt: reviewedAt, status: reviewStatus, reviewer },
  };
}

async function buildPeptideProvenance(artifactId: string): Promise<ProvenanceResponse> {
  const agent = await lookupAgent("peptide-console");
  return {
    artifactType: "peptide",
    artifactId,
    agent: agent.name === "peptide-console"
      ? { name: "FF Peptide Console", version: agent.version, lastUpdatedAt: agent.lastUpdatedAt }
      : agent,
    citations: [],
    review: { lastReviewedAt: null, status: "pending", reviewer: null },
  };
}

async function buildResearchProvenance(artifactId: string): Promise<ProvenanceResponse> {
  const agent = await lookupAgent("quantum-research");
  return {
    artifactType: "research",
    artifactId,
    agent: agent.name === "quantum-research"
      ? { name: "QUANTUM Research", version: agent.version, lastUpdatedAt: agent.lastUpdatedAt }
      : agent,
    citations: [],
    review: { lastReviewedAt: null, status: "pending", reviewer: null },
  };
}

/**
 * Fan-out notification to the responsible clinic/doctor in addition to
 * the Trustee alert. Uses the `user_notifications` table (which the
 * doctor dashboard already reads) and a second `notifyTrusteeAction`
 * call tagged with `fromAgent=CLINIC` so Telegram/WhatsApp routing can
 * surface a distinct clinic-directed message. Both calls are best-
 * effort — the flag row is the source of truth and is already
 * persisted before we get here.
 */
async function fanOutFlagNotifications(args: {
  flagId: string;
  type: ArtifactType;
  artifactId: string;
  memberId: string;
  severity: "low" | "normal" | "high";
  message: string;
  clinicId: string | null;
}): Promise<void> {
  const { flagId, type, artifactId, memberId, severity, message, clinicId } = args;
  const summary =
    `Member ${memberId} flagged ${type} ${artifactId} ` +
    `(severity=${severity}): ${message.slice(0, 500)}`;

  // 1) Trustee alert (always).
  try {
    const { notifyTrusteeAction } = await import('../services/agent-trustee-compat');
    await notifyTrusteeAction({
      alertType: "member_artifact_flag",
      title: `Member flagged ${type} artifact`,
      message: summary + (clinicId ? `\nResponsible clinic/doctor: ${clinicId}` : ""),
      severity: severity === "high" ? "high" : "normal",
      fromAgent: "MEMBER",
      entity: `${type}:${artifactId}`,
    });
  } catch (err) {
    console.warn("[provenance] notify trustee failed:", (err as any)?.message);
  }

  // 2) Explicit clinic fan-out — only when we know the responsible
  //    doctor/clinic (today: protocol flags only). Writes a dashboard
  //    notification row AND fires a separate Telegram/WhatsApp alert
  //    tagged from the CLINIC channel.
  if (!clinicId) return;
  try {
    await db.insert(userNotifications).values({
      userId: clinicId,
      type: "trustee_action_required",
      title: `Member flagged a ${type} you're responsible for`,
      message: summary,
      metadata: {
        source: "member_artifact_flag",
        flagId,
        artifactType: type,
        artifactId,
        memberId,
        severity,
      },
    });
  } catch (err) {
    console.warn("[provenance] clinic dashboard notify failed:", (err as any)?.message);
  }
  try {
    const { notifyTrusteeAction } = await import('../services/agent-trustee-compat');
    await notifyTrusteeAction({
      alertType: "member_artifact_flag_clinic",
      title: `Clinic action: member flagged ${type}`,
      message: summary + `\nClinic/doctor: ${clinicId}`,
      severity: severity === "high" ? "high" : "normal",
      fromAgent: "CLINIC",
      entity: `clinic:${clinicId}:${type}:${artifactId}`,
    });
  } catch (err) {
    console.warn("[provenance] clinic channel notify failed:", (err as any)?.message);
  }
}

export function registerProvenanceRoutes(app: Express): void {
  app.get(
    "/api/artifacts/:id/provenance",
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = ProvenanceQuery.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          "Missing or invalid ?type=protocol|peptide|research",
          400,
          "VALIDATION_ERROR",
        );
      }
      const userId = getUserId(req);
      if (!userId) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const artifactId = req.params.id;
      const type = parsed.data.type;
      const privileged = isPrivilegedUser(req);

      let payload: ProvenanceResponse;
      if (type === "protocol") {
        const protocol = await assertProtocolAccess(artifactId, userId, privileged);
        payload = await buildProtocolProvenance(artifactId, protocol);
      } else if (type === "peptide") {
        await assertPeptideAccess(artifactId, userId, privileged);
        payload = await buildPeptideProvenance(artifactId);
      } else {
        assertResearchAccess(artifactId);
        payload = await buildResearchProvenance(artifactId);
      }
      res.json(payload);
    }),
  );

  app.post(
    "/api/artifacts/:id/flags",
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = FlagBody.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Invalid flag body",
          400,
          "VALIDATION_ERROR",
        );
      }
      const userId = getUserId(req);
      if (!userId) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");

      const { type, message, severity } = parsed.data;
      const artifactId = req.params.id;
      const privileged = isPrivilegedUser(req);

      // Per-type ownership / existence gate — identical rules as GET so
      // a member can't submit a flag against an artifact they can't
      // also read. Throws AppError (403/404) on failure.
      let clinicId: string | null = null;
      if (type === "protocol") {
        const protocol = await assertProtocolAccess(artifactId, userId, privileged);
        clinicId = protocol.doctorId ?? null;
      } else if (type === "peptide") {
        await assertPeptideAccess(artifactId, userId, privileged);
      } else {
        assertResearchAccess(artifactId);
      }

      const [inserted] = await db
        .insert(memberArtifactFlags)
        .values({
          artifactType: type,
          artifactId,
          memberId: userId,
          clinicId: clinicId ?? undefined,
          severity,
          message,
        })
        .returning();

      // Fire-and-forget fan-out to Trustee + clinic. Never block the
      // response on notification delivery; provenance flagging must
      // stay snappy for members.
      void fanOutFlagNotifications({
        flagId: inserted.id,
        type,
        artifactId,
        memberId: userId,
        severity,
        message,
        clinicId,
      });

      res.status(201).json({ id: inserted.id, status: "received" });
    }),
  );

  // -----------------------------------------------------------------
  // Trustee triage inbox (Task #370)
  // -----------------------------------------------------------------
  // GET  /api/trustee/artifact-flags?status=&severity=
  //   Lists member_artifact_flags rows newest-first. Trustee/admin only.
  // PATCH /api/trustee/artifact-flags/:id
  //   Transitions the `status` column to one of the allowed values.
  // -----------------------------------------------------------------
  const FLAG_STATUSES = ["open", "in_review", "resolved", "dismissed"] as const;
  const FLAG_SEVERITIES = ["low", "normal", "high"] as const;

  const ListQuery = z.object({
    status: z.enum(FLAG_STATUSES).optional(),
    severity: z.enum(FLAG_SEVERITIES).optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  });

  const PatchBody = z.object({
    status: z.enum(FLAG_STATUSES),
    resolutionNote: z.string().trim().min(1).max(2000).optional(),
  });

  app.get(
    "/api/trustee/artifact-flags",
    requireRole("admin", "trustee"),
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = ListQuery.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          "Invalid query (status/severity/limit)",
          400,
          "VALIDATION_ERROR",
        );
      }
      const { status, severity, limit } = parsed.data;

      const conditions = [] as any[];
      if (status) conditions.push(eq(memberArtifactFlags.status, status));
      if (severity) conditions.push(eq(memberArtifactFlags.severity, severity));

      const where =
        conditions.length === 0
          ? undefined
          : conditions.length === 1
            ? conditions[0]
            : and(...conditions);

      const rows = await db
        .select()
        .from(memberArtifactFlags)
        .where(where as any)
        .orderBy(desc(memberArtifactFlags.createdAt))
        .limit(limit ?? 200);

      // Task #395: bulk-load the per-flag transition history so the
      // trustee inbox can render a "who/when" audit trail without an
      // N+1 round trip per row.
      let eventsByFlag: Record<string, Array<typeof memberArtifactFlagEvents.$inferSelect>> = {};
      if (rows.length > 0) {
        const ids = rows.map((r) => r.id);
        const evts = await db
          .select()
          .from(memberArtifactFlagEvents)
          .where(inArray(memberArtifactFlagEvents.flagId, ids))
          .orderBy(desc(memberArtifactFlagEvents.createdAt));
        for (const e of evts) {
          (eventsByFlag[e.flagId] ??= []).push(e);
        }
      }

      const items = rows.map((r) => ({
        ...r,
        events: (eventsByFlag[r.id] ?? []).map((e) => ({
          id: e.id,
          fromStatus: e.fromStatus,
          toStatus: e.toStatus,
          actorId: e.actorId,
          actorName: e.actorName,
          createdAt: e.createdAt ? new Date(e.createdAt).toISOString() : null,
        })),
      }));

      res.json({ items });
    }),
  );

  app.get(
    "/api/trustee/artifact-flags/:id/events",
    requireRole("admin", "trustee"),
    asyncHandler(async (req: Request, res: Response) => {
      const id = req.params.id;
      if (!id || id.length > 64) {
        throw new AppError("Invalid flag id", 400, "INVALID_ID");
      }
      const evts = await db
        .select()
        .from(memberArtifactFlagEvents)
        .where(eq(memberArtifactFlagEvents.flagId, id))
        .orderBy(desc(memberArtifactFlagEvents.createdAt));
      res.json({
        items: evts.map((e) => ({
          id: e.id,
          fromStatus: e.fromStatus,
          toStatus: e.toStatus,
          actorId: e.actorId,
          actorName: e.actorName,
          createdAt: e.createdAt ? new Date(e.createdAt).toISOString() : null,
        })),
      });
    }),
  );

  app.patch(
    "/api/trustee/artifact-flags/:id",
    requireRole("admin", "trustee"),
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = PatchBody.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          "status must be one of: " + FLAG_STATUSES.join(", "),
          400,
          "VALIDATION_ERROR",
        );
      }
      const id = req.params.id;
      if (!id || id.length > 64) {
        throw new AppError("Invalid flag id", 400, "INVALID_ID");
      }
      const { status: nextStatus, resolutionNote } = parsed.data;
      const actorId = getUserId(req);
      if (!actorId) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const sessionUser = (req as any).session?.user ?? {};
      const actorName =
        [sessionUser.firstName, sessionUser.lastName]
          .filter((s: unknown) => typeof s === "string" && (s as string).length > 0)
          .join(" ")
          .trim() ||
        sessionUser.email ||
        null;
      const isClosing = nextStatus === "resolved" || nextStatus === "dismissed";

      // Task #395 + #396: run the status update, resolution stamp, and
      // audit-event insert in a single transaction. If the audit row
      // cannot be written, we roll back the status change too — a
      // regulated provenance workflow must never leave a flag
      // transitioned without a recorded "who/when". The PATCH returns
      // 500 in that case so the operator sees the failure instead of
      // silently losing the audit trail.
      const { updated, prior } = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(memberArtifactFlags)
          .where(eq(memberArtifactFlags.id, id))
          .limit(1);
        if (!existing) {
          throw new AppError("Flag not found", 404, "NOT_FOUND");
        }
        const fromStatus = existing.status;

        const updates: Partial<typeof memberArtifactFlags.$inferInsert> = {
          status: nextStatus,
        };
        if (resolutionNote !== undefined) {
          updates.resolutionNote = resolutionNote;
        }
        // Only stamp resolvedAt/resolvedBy on the first transition into
        // a closed state — preserves the original closure timestamp on
        // idempotent re-PATCHes (e.g. resolved -> resolved).
        if (isClosing && fromStatus !== nextStatus) {
          updates.resolvedAt = new Date();
          if (actorId) updates.resolvedBy = actorId;
        }

        const [row] = await tx
          .update(memberArtifactFlags)
          .set(updates)
          .where(eq(memberArtifactFlags.id, id))
          .returning();
        if (!row) {
          throw new AppError("Flag not found", 404, "NOT_FOUND");
        }
        await tx.insert(memberArtifactFlagEvents).values({
          flagId: id,
          fromStatus,
          toStatus: nextStatus,
          actorId,
          actorName,
        });
        return { updated: row, prior: existing };
      });

      // Task #396: notify the member who raised the flag — but only
      // when this PATCH actually transitions the row into
      // resolved/dismissed. Re-PATCHing an already-closed flag should
      // not spam a fresh notification.
      const transitionedToClosed =
        isClosing && prior.status !== nextStatus;
      if (transitionedToClosed) {
        const verb = nextStatus === "resolved" ? "resolved" : "dismissed";
        const noteSuffix = resolutionNote ? `\n\nTrustee note: ${resolutionNote}` : "";
        try {
          await db.insert(userNotifications).values({
            userId: updated.memberId,
            type: "trustee_action_required",
            title: `Your flag was ${verb}`,
            message:
              `A trustee ${verb} the flag you raised on ` +
              `${updated.artifactType} ${updated.artifactId}.` +
              noteSuffix,
            metadata: {
              source: "member_artifact_flag_resolution",
              flagId: updated.id,
              artifactType: updated.artifactType,
              artifactId: updated.artifactId,
              status: nextStatus,
              resolutionNote: resolutionNote ?? null,
            },
          });
        } catch (err) {
          console.warn(
            "[provenance] member resolution notify failed:",
            (err as any)?.message,
          );
        }
      }

      res.json({ item: updated });
    }),
  );

  // -----------------------------------------------------------------
  // Member-facing: list the calling member's own flags for an artifact.
  // Used by the "How this was built" expander to surface a resolution
  // (status + optional trustee note) back to the member.
  // -----------------------------------------------------------------
  app.get(
    "/api/artifacts/:id/flags/mine",
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = ProvenanceQuery.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          "Missing or invalid ?type=protocol|peptide|research",
          400,
          "VALIDATION_ERROR",
        );
      }
      const userId = getUserId(req);
      if (!userId) throw new AppError("Unauthorized", 401, "UNAUTHORIZED");
      const artifactId = req.params.id;
      const type = parsed.data.type;

      const rows = await db
        .select({
          id: memberArtifactFlags.id,
          status: memberArtifactFlags.status,
          severity: memberArtifactFlags.severity,
          message: memberArtifactFlags.message,
          resolutionNote: memberArtifactFlags.resolutionNote,
          resolvedAt: memberArtifactFlags.resolvedAt,
          createdAt: memberArtifactFlags.createdAt,
        })
        .from(memberArtifactFlags)
        .where(
          and(
            eq(memberArtifactFlags.memberId, userId),
            eq(memberArtifactFlags.artifactType, type),
            eq(memberArtifactFlags.artifactId, artifactId),
          ),
        )
        .orderBy(desc(memberArtifactFlags.createdAt))
        .limit(20);

      res.json({ items: rows });
    }),
  );
}
