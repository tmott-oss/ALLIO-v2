/**
 * Smoke-test harness (Task #244).
 *
 * Runs HTTP-based checks against the running API + ffpma dev servers to
 * catch the bug class that shipped Diane: silent 401s and broken pages.
 * Designed to finish in <5 min so trustees actually run it before deploys.
 *
 * Coverage:
 *   - Pages: every static `<Route path>` discovered in artifacts/ffpma/src/App.tsx
 *   - APIs:  every static `app.METHOD("/api/...")` registration in
 *            artifacts/api-server/src — GETs run as-is; non-GETs send an
 *            empty body and accept 400/422 as proof-of-reach (validation
 *            error means the route + auth pipeline survived). Routes that
 *            would mutate real data without a payload are skipped via
 *            DESTRUCTIVE_SKIP / API_SKIP.
 *            Routes with `:param` placeholders are excluded (no fixtures).
 *   - Diane regression: list → create → message (SSE) → delete (cleanup).
 *   - Optional browser pass (Playwright): visits each page, fails on any
 *            uncaught console.error / pageerror.
 *
 * Public surface:
 *   runSmokeTests({ apiBase, webBase, browser? })  → SmokeReport
 *   getLastSmokeReport()                           → SmokeReport | null
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { or, ilike, eq } from "drizzle-orm";
import { db } from "../db";
import {
  sentinelNotifications,
  agentTasks,
  legalDocuments,
  moduleBookmarks,
  vitalityAssessments,
  labOrders,
  labResults,
  savedTestPanels,
  plasmaDevices,
} from "@shared/schema";
import { sendToTrustee } from './agent-trustee-compat';

// NB: do NOT import `log` from ../index — that pulls in the express bootstrap
// and re-binds port 5000 when this module is loaded by the CLI runner.
function log(message: string, source = "smoke") {
  // eslint-disable-next-line no-console
  console.log(`[${source}] ${message}`);
}

export type SmokeStatus = "pass" | "fail" | "skip";

export type SmokePersonaId = "member" | "doctor" | "admin" | "trustee";

export interface SmokeCheck {
  category: "page" | "api" | "diane" | "browser" | "mutation";
  name: string;
  method?: string;
  target: string;
  status: SmokeStatus;
  httpCode?: number;
  durationMs: number;
  message?: string;
  /** Role-persona this check ran under (api/diane only). */
  persona?: SmokePersonaId;
}

export interface SmokePersonaTotals {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface SmokeOrphanReap {
  /** Logical entity (table) the row was deleted from. */
  entity: string;
  /** Number of rows removed. */
  deleted: number;
  /** Optional error message if the sweep failed for this entity. */
  error?: string;
}

export interface SmokeReport {
  ranAt: string;
  trigger: "manual" | "scheduled" | "deploy" | "cli";
  apiBase: string;
  webBase: string;
  testUserId: string;
  durationMs: number;
  totals: { total: number; passed: number; failed: number; skipped: number };
  /** Per-role pass/fail breakdown so admin/doctor/trustee regressions stand out. */
  personaTotals?: Partial<Record<SmokePersonaId, SmokePersonaTotals>>;
  checks: SmokeCheck[];
  /**
   * Pre-run sweep results: orphaned smoke rows that escaped previous cleanup
   * (e.g. a run was killed mid-flow). Empty / undefined in production where
   * the sweep never runs.
   */
  orphansReaped?: SmokeOrphanReap[];
  ok: boolean;
}

export interface RunOptions {
  apiBase?: string;
  webBase?: string;
  testUserId?: string;
  trigger?: SmokeReport["trigger"];
  emitSentinelOnRed?: boolean;
  /** Run a Playwright pass that captures console errors (slower; default off). */
  browser?: boolean;
  /** Override the default persona userIds (env vars override defaults too). */
  personas?: Partial<Record<SmokePersonaId, string>>;
}

// Defaults chosen for breadth: each persona has the wp_role our requireRole
// helper will accept for routes scoped to that role. Override per-env via
// SMOKE_USER_<ROLE> env vars or RunOptions.personas.
//   member:  406teresa@gmail.com   (wp_roles: member)
//   doctor:  annb@kw.com           (wp_roles: doctor)
//   admin:   accounting@…          (wp_roles: administrator)
//   trustee: blake@forgottenformula.com (administrator + email matches the
//            TRUSTEE_EMAIL_HINTS list in working-auth, satisfying both
//            requireRole("admin") and requireRole("trustee"))
const DEFAULT_PERSONA_IDS: Record<SmokePersonaId, string> = {
  member: "aaf23c41-0bb0-4c67-9f99-48d16dbcd19d",
  doctor: "04dcb380-576f-47cb-8a8a-f1eefd5636f8",
  admin: "f2a06661-587d-4d07-b9dc-205bc52bbd43",
  trustee: "dbe03035-f2bc-4178-a4fa-1490cd9a0b85",
};
const DEFAULT_TEST_USER_ID = DEFAULT_PERSONA_IDS.member; // back-compat

// Repo root is two levels up from artifacts/api-server/src/services/.
// In an ESM dev run we resolve from import.meta.url; in the bundled CJS
// production build, import.meta.url is empty/undefined so we fall back to
// __dirname (set by Node for CJS) and finally process.cwd().
const HERE = (() => {
  try {
    if (typeof import.meta?.url === "string" && import.meta.url !== "") {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {}
  if (typeof __dirname === "string" && __dirname !== "") return __dirname;
  return process.cwd();
})();
const REPO_ROOT = path.resolve(HERE, "../../../..");
const APP_TSX = path.join(REPO_ROOT, "artifacts/ffpma/src/App.tsx");
const API_SRC_DIR = path.join(REPO_ROOT, "artifacts/api-server/src");

// ─── Route discovery ─────────────────────────────────────────────────────────
// We auto-discover routes from source rather than hand-curating to keep the
// harness honest as the product evolves. Anything that needs special-case
// status handling lives in the OVERRIDES table below.

interface DiscoveredApi {
  method: string;
  path: string;
  auth: "public" | "auth" | "role" | "admin";
  /** Roles named in `requireRole(...)` for this route (deduped, lowercase). */
  roles?: string[];
}

/**
 * Scan from `start` (right after an opening `(`) to the matching `)` and
 * return the buffer between them. Used so we can capture the full middleware
 * arg list of a route registration — e.g. `requireRole("admin", "trustee")` —
 * which the original simple `[^,)]*` regex truncated at the first inner `,`.
 */
function readBalancedParens(txt: string, start: number): { buf: string; end: number } {
  let i = start;
  let depth = 1;
  let buf = "";
  while (i < txt.length && depth > 0) {
    const ch = txt[i];
    if (ch === "(") depth++;
    else if (ch === ")") { depth--; if (depth === 0) break; }
    buf += ch;
    i++;
  }
  return { buf, end: i };
}

/** Extract role names from any number of requireRole(...) calls in the text. */
function extractRequireRoleNames(mw: string): string[] {
  const out = new Set<string>();
  const re = /requireRole\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(mw)) !== null) {
    const { buf } = readBalancedParens(mw, m.index + m[0].length);
    for (const sm of buf.matchAll(/["'`]([a-zA-Z_][\w-]*)["'`]/g)) {
      out.add(sm[1].toLowerCase());
    }
  }
  if (/requireAdmin\b/.test(mw)) out.add("admin");
  return [...out];
}

function discoverPageRoutes(): string[] {
  let txt: string;
  try {
    txt = fs.readFileSync(APP_TSX, "utf8");
  } catch {
    return ["/"];
  }
  const out = new Set<string>();
  for (const m of txt.matchAll(/<Route\s+path="([^"]+)"/g)) {
    const p = m[1];
    if (!p.startsWith("/")) continue;
    if (p.includes(":")) continue; // dynamic segments need fixtures
    out.add(p);
  }
  if (!out.has("/")) out.add("/");
  return [...out].sort();
}

function discoverApiRoutes(): DiscoveredApi[] {
  const files: { path: string; txt: string }[] = [];
  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name === "scripts" || e.name === "dist") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".ts") && !e.name.endsWith(".d.ts")) {
        files.push({ path: p, txt: fs.readFileSync(p, "utf8") });
      }
    }
  }
  walk(API_SRC_DIR);

  const seen = new Map<string, DiscoveredApi>();
  function record(method: string, p: string, mw: string) {
    if (p.includes(":")) return; // skip params
    const key = `${method} ${p}`;
    if (seen.has(key)) return;
    const roles = extractRequireRoleNames(mw);
    const auth: DiscoveredApi["auth"] =
      roles.includes("admin") || /requireAdmin/.test(mw) ? "admin"
      : roles.length > 0 ? "role"
      : /requireAuth/.test(mw) ? "auth"
      : "public";
    seen.set(key, { method, path: p, auth, roles: roles.length ? roles : undefined });
  }

  // Pass 1: direct app.METHOD("/api/...") registrations. We use a balanced
  // paren scan over the rest of the args so role lists like
  // `requireRole("admin", "trustee")` aren't truncated at the inner comma.
  const appHeadRe = /(app|router)\.(get|post|put|patch|delete)\(\s*["'`](\/api\/[^"'`]+)["'`]\s*,/g;
  for (const { txt } of files) {
    for (const m of txt.matchAll(appHeadRe)) {
      if (m[1] !== "app") continue; // routers handled in pass 2
      const after = (m.index ?? 0) + m[0].length;
      const { buf } = readBalancedParens(txt, after);
      record(m[2].toUpperCase(), m[3], buf);
    }
  }

  // Pass 2: routers mounted via app.use("/api/<base>", [middleware,] routerVar).
  // Parse each mount, then resolve the router's source file and harvest
  // `router.METHOD("/sub")` declarations, joining base + sub.
  // Match the path arg + a balanced-paren scan for the rest of the args so
  // patterns like `app.use("/x", requireRole("admin"), router)` aren't
  // truncated at the inner ")".
  function findUses(txt: string): Array<{ base: string; tail: string }> {
    const out: Array<{ base: string; tail: string }> = [];
    const head = /app\.use\(\s*["'`](\/api\/[^"'`]+)["'`]\s*,/g;
    for (const m of txt.matchAll(head)) {
      const base = m[1];
      let i = (m.index ?? 0) + m[0].length;
      let depth = 1; // we're already inside app.use(
      let buf = "";
      while (i < txt.length && depth > 0) {
        const ch = txt[i];
        if (ch === "(") depth++;
        else if (ch === ")") { depth--; if (depth === 0) break; }
        buf += ch;
        i++;
      }
      out.push({ base, tail: buf });
    }
    return out;
  }
  // Map identifier -> source file path, derived from local imports.
  const importRe = /import\s+(?:\*\s+as\s+|\{[^}]*\}\s+from\s+|(\w+)\s+from\s+)["'`](\.\.?\/[^"'`]+)["'`]/g;

  for (const { path: file, txt } of files) {
    const dir = path.dirname(file);
    // Build local import alias → resolved file path map for THIS file.
    const aliases = new Map<string, string>();
    function resolveAlias(alias: string, rel: string) {
      const candidates = [
        path.resolve(dir, `${rel}.ts`),
        path.resolve(dir, rel, "index.ts"),
        path.resolve(dir, `${rel}.tsx`),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) { aliases.set(alias, c); return; }
      }
    }
    for (const m of txt.matchAll(importRe)) {
      const [, alias, rel] = m;
      if (alias) resolveAlias(alias, rel);
    }
    // Dynamic import pattern: `const x = (await import("./path")).default`
    const dynRe = /(?:const|let|var)\s+(\w+)\s*=\s*\(\s*await\s+import\(\s*["'`](\.\.?\/[^"'`]+)["'`]\s*\)\s*\)\.default/g;
    for (const m of txt.matchAll(dynRe)) {
      resolveAlias(m[1], m[2]);
    }
    for (const u of findUses(txt)) {
      const base = u.base.replace(/\/$/, "");
      const tail = u.tail;
      // Detect mount-level auth middleware so child routes inherit it.
      const mountAuth =
        /requireRole\(\s*["']admin/.test(tail) || /requireAdmin/.test(tail) ? "admin"
        : /requireRole/.test(tail) ? "role"
        : /requireAuth/.test(tail) ? "auth"
        : null;
      // Last bare identifier in the use() arg list is the router var.
      const idents = [...tail.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)].map(x => x[1]);
      const routerVar = idents
        .filter(id => !["requireAuth", "requireRole", "requireAdmin", "express", "Router"].includes(id))
        .pop();
      if (!routerVar) continue;
      const routerFile = aliases.get(routerVar);
      if (!routerFile) continue;
      const rTxt = fs.readFileSync(routerFile, "utf8");
      // Mount-level requireRole roles, captured so child routes inherit them.
      const mountRoles = extractRequireRoleNames(tail);
      const childHeadRe = /router\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]\s*,/g;
      // Also accept zero-middleware registrations like router.get("/x", handler)
      // by separately capturing route+path even when no comma-middleware exists.
      for (const cm of rTxt.matchAll(childHeadRe)) {
        const sub = cm[2].startsWith("/") ? cm[2] : `/${cm[2]}`;
        const full = sub === "/" ? base : `${base}${sub}`;
        const after = (cm.index ?? 0) + cm[0].length;
        const { buf: childMw } = readBalancedParens(rTxt, after);
        // Inherit mount auth if the child doesn't declare its own.
        const childRoles = extractRequireRoleNames(childMw);
        const childHasGuard = /require(Auth|Role|Admin)/.test(childMw);
        const effectiveMw = childHasGuard
          ? childMw
          : mountRoles.length > 0
            ? `requireRole(${mountRoles.map((r) => `"${r}"`).join(",")})`
            : mountAuth === "auth"
              ? `requireAuth`
              : childMw;
        // Make sure inherited roles are merged into the child record even when
        // the child registered its own auth middleware (the more permissive of
        // the two wins because requireAuth + requireRole both check session).
        if (mountRoles.length > 0 && childRoles.length === 0 && childHasGuard) {
          record(cm[1].toUpperCase(), full,
            `${childMw} requireRole(${mountRoles.map((r) => `"${r}"`).join(",")})`,
          );
        } else {
          record(cm[1].toUpperCase(), full, effectiveMw);
        }
      }
    }
  }

  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Per-route status overrides for endpoints whose "healthy" response isn't a 2xx
 * for our test member. Anything not listed defaults to {200,204,304}.
 *   - admin-only routes get {200,403} since the test member is a regular member
 *   - validation-required GETs get {200,400}
 *   - unmounted/lazy routes get {200,404}
 */
const API_STATUS_OVERRIDES: Record<string, number[]> = {
  // validation-required GETs (smoke can't supply meaningful query params)
  "GET /api/recruitment/pitch-deck-info": [200, 400, 429],
  // routes that 404 when there's no current record for this member
  "GET /api/vitality/me": [200, 404],
  "GET /api/plasma-device/presets": [200, 404],
  "GET /api/pulsedtech/articles": [200, 404],
  // External integration probes — accept 5xx since the failure mode is the
  // upstream service being unavailable, not our code regressing.
  "GET /api/woocommerce/products": [200, 500, 502, 503, 504],
};

// Skip routes that are designed to long-poll/stream, expect specific query
// params, or are documented in coverage but not actually mounted.
const API_SKIP = new Set<string>([
  "GET /api/sse",
  "GET /api/diane/stream",
  "GET /api/canva/oauth/callback", // OAuth callback expects ?code=
  // Documented in AUTH-COVERAGE.md but registered behind a flag the dev
  // env doesn't set — treating as a known unmounted route, not a regression.
  "GET /api/support/agents",
  "GET /api/support/conversations",
  "GET /api/webhooks/wordpress/status",
  // OpenClaw routes use a separate API-key auth (X-Trustee-Key) the smoke
  // member session can't satisfy. Coverage handled by openclaw-telegram-bot.
  "GET /api/openclaw/outbox",
  "GET /api/openclaw/status",
  "GET /api/openclaw/tasks",
  "GET /api/openclaw/heartbeat",
]);

// Non-GET endpoints we deliberately do NOT probe, even with an empty body,
// because a successful (or partially successful) call would mutate real
// state, log out the smoke session, trigger expensive background work, or
// hit an external paid API. Diane endpoints are covered by the regression
// block separately, so we exclude them here.
const DESTRUCTIVE_SKIP = new Set<string>([
  // session lifecycle — would log the persona out mid-run
  "POST /api/auth/logout",
  "POST /api/auth/dev-login",
  "POST /api/auth/login",
  // Diane is covered by checkDianeRegression with a real payload
  "POST /api/diane/conversations",
  "POST /api/diane/conversations/:id/messages",
  "DELETE /api/diane/conversations/:id",
  // expensive background runs / external paid APIs
  "POST /api/sentinel/run-now",
  "POST /api/sentinel/audit/run",
  "POST /api/sentinel/auto-implementer/run",
  "POST /api/canva/generate",
  "POST /api/sentinel/pixel/trigger",
  "POST /api/research/openalex",
  "POST /api/research/pubmed",
  // Different auth schemes (X-Trustee-Key / mTLS / signed webhook) the
  // smoke session can't satisfy — covered by their own integration tests.
  "POST /api/openclaw/response",
  "POST /api/openclaw/send",
  "POST /api/openclaw/webhook",
  "POST /api/clinic-nodes/heartbeat",
  "POST /api/sync/node",
  // OAuth-init endpoint that 412s without a connected Canva tenant.
  "POST /api/canva/oauth/authorize-url",
  // Webhook receivers (Stripe / payments / sentinel) — signature-based
  // auth that the smoke session can't satisfy by design.
  "POST /api/checkout/stripe/webhook",
  "POST /api/payments/webhook",
  "PUT /api/sentinel/audit/config",
  // Internal-only endpoint with its own service-token auth.
  "POST /api/protocol-assembly/batch-generate",
]);

/** Non-GET methods are smoke-probed by sending {} and checking the route is
 *  reachable + auth-routed. 400/422 are accepted because they prove the
 *  endpoint validated our (empty) input — i.e., it didn't 404, didn't 401,
 *  didn't crash. DELETE is treated like other mutators: skipped unless the
 *  exact path appears in API_STATUS_OVERRIDES. */
function isDestructiveOrUnsafe(r: DiscoveredApi): boolean {
  const key = `${r.method} ${r.path}`;
  if (DESTRUCTIVE_SKIP.has(key)) return true;
  // Skip path-param routes outright — we have no fixture to fill `:id`,
  // and a literal ":id" segment would either 400 (fine) or 500 (noise).
  if (r.path.includes(":")) return true;
  // Skip any DELETE that isn't explicitly allow-listed; deletes are the
  // most dangerous default and the least informative when probed blind.
  if (r.method === "DELETE" && !API_STATUS_OVERRIDES[key]) return true;
  return false;
}

// ─── Orphan sweep ────────────────────────────────────────────────────────────
// MUTATION_FLOWS namespaces every row it creates with the documented
// "[smoke]" / "[smoke trustee]" / "SMOKE-" prefixes and pairs each create
// with an immediate cleanup DELETE. If a run is killed mid-flow (signal,
// crash, network blip, host eviction) the cleanup never fires and the
// orphan row pollutes doctor / trustee dashboards forever.
//
// `sweepSmokeOrphans()` reaps any such rows BEFORE the next run mutates
// the database, so the harness self-heals across restarts. It is gated to
// non-production environments — production should never see smoke rows.
//
// To add a new entity here:
//   1. Make sure the corresponding MUTATION_FLOWS step uses one of the
//      documented prefixes ("[smoke]", "[smoke trustee]", "SMOKE-",
//      "smoke-test-…", "smoke-harness").
//   2. Add an entry to SWEEP_TABLES below pointing at the column whose
//      value carries that prefix.

/**
 * Strict allow-list gate: the sweep only runs in environments where smoke
 * rows are expected. We do NOT just check `NODE_ENV !== "production"`
 * because a misconfigured prod box (NODE_ENV unset) would otherwise opt
 * into destructive deletes by accident. Required signal: an explicit
 * dev/test NODE_ENV, or CI=true (any standard CI env), or
 * SMOKE_ALLOW_SWEEP=1 for one-off ops use.
 */
function isSweepAllowed(): boolean {
  if (process.env.SMOKE_ALLOW_SWEEP === "1") return true;
  if (process.env.CI && process.env.CI !== "false" && process.env.CI !== "0") return true;
  const env = process.env.NODE_ENV;
  return env === "development" || env === "test";
}

interface SweepTableSpec {
  entity: string;
  /** Returns a drizzle WHERE expression matching every smoke-namespaced row. */
  match: () => any;
  /** drizzle table reference. */
  table: any;
}

const SWEEP_TABLES: SweepTableSpec[] = [
  // legal_documents.title is the harness's namespaced field; createdBy is
  // the secondary marker so rows missing the title prefix (e.g. PATCHed)
  // are still reaped.
  {
    entity: "legal_documents",
    table: legalDocuments,
    match: () =>
      or(
        ilike(legalDocuments.title, "[smoke]%"),
        ilike(legalDocuments.title, "[smoke trustee]%"),
        eq(legalDocuments.createdBy, "SMOKE-TESTS"),
      ),
  },
  // agent_tasks: the harness uses agentId="smoke-harness"; the title
  // prefix catches rows whose agentId may have been overwritten.
  {
    entity: "agent_tasks",
    table: agentTasks,
    match: () =>
      or(
        eq(agentTasks.agentId, "smoke-harness"),
        ilike(agentTasks.title, "[smoke]%"),
        ilike(agentTasks.title, "[smoke trustee]%"),
      ),
  },
  // module_bookmarks: moduleId is `smoke-${ts}`; notes is the secondary
  // marker for older rows that used a different module id pattern.
  {
    entity: "module_bookmarks",
    table: moduleBookmarks,
    match: () =>
      or(
        ilike(moduleBookmarks.moduleId, "smoke-%"),
        ilike(moduleBookmarks.notes, "[smoke]%"),
      ),
  },
  // vitality_assessments: every smoke row uses memberId="smoke-test-member".
  {
    entity: "vitality_assessments",
    table: vitalityAssessments,
    match: () =>
      or(
        eq(vitalityAssessments.memberId, "smoke-test-member"),
        ilike(vitalityAssessments.memberName, "[smoke]%"),
      ),
  },
  // lab_results FK-references lab_orders ON DELETE SET NULL — order matters:
  // reap results first so a stray result blocking nothing is also cleared.
  {
    entity: "lab_results",
    table: labResults,
    match: () =>
      or(
        eq(labResults.memberId, "smoke-test-member"),
        ilike(labResults.memberName, "[smoke]%"),
        ilike(labResults.testName, "[smoke]%"),
      ),
  },
  {
    entity: "lab_orders",
    table: labOrders,
    match: () =>
      or(
        eq(labOrders.memberId, "smoke-test-member"),
        ilike(labOrders.memberName, "[smoke]%"),
      ),
  },
  {
    entity: "saved_test_panels",
    table: savedTestPanels,
    match: () => ilike(savedTestPanels.name, "[smoke]%"),
  },
  // plasma_devices: serialNumber is `SMOKE-${ts}`; name is the secondary
  // marker. plasma_session_logs has no FK cascade but smoke rows never
  // generate sessions, so a plain DELETE is safe.
  {
    entity: "plasma_devices",
    table: plasmaDevices,
    match: () =>
      or(
        ilike(plasmaDevices.serialNumber, "SMOKE-%"),
        ilike(plasmaDevices.name, "[smoke]%"),
      ),
  },
];

/**
 * Delete any rows whose namespaced column begins with the documented smoke
 * prefix. Returns one entry per entity with the row count reaped (or an
 * error message if the DELETE failed). Skipped entirely in production.
 */
export async function sweepSmokeOrphans(): Promise<SmokeOrphanReap[]> {
  if (!isSweepAllowed()) return [];
  const out: SmokeOrphanReap[] = [];
  for (const spec of SWEEP_TABLES) {
    try {
      const res: any = await db.delete(spec.table).where(spec.match());
      // pg returns { rowCount } on the result; fall back to 0 when the
      // driver doesn't expose it (so a successful sweep never crashes).
      const deleted = typeof res?.rowCount === "number" ? res.rowCount : 0;
      out.push({ entity: spec.entity, deleted });
    } catch (err: any) {
      out.push({
        entity: spec.entity, deleted: 0,
        error: err?.message ?? String(err),
      });
    }
  }
  return out;
}

// ─── HTTP helpers ────────────────────────────────────────────────────────────

interface FetchOpts {
  method?: string;
  body?: any;
  headers?: Record<string, string>;
  timeoutMs?: number;
  cookie?: string;
}

interface FetchResult {
  ok: boolean;
  status: number;
  body: string;
  setCookie?: string;
  durationMs: number;
  error?: string;
}

async function timedFetch(url: string, opts: FetchOpts = {}): Promise<FetchResult> {
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 12000);
  try {
    const headers: Record<string, string> = { Accept: "*/*", ...(opts.headers ?? {}) };
    if (opts.cookie) headers.Cookie = opts.cookie;
    if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";

    const res = await fetch(url, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
      redirect: "manual",
    });
    let body = "";
    try {
      const reader = res.body?.getReader();
      if (reader) {
        let total = 0;
        while (total < 64 * 1024) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          body += new TextDecoder().decode(value);
        }
        try { reader.cancel(); } catch {}
      }
    } catch {}
    return {
      ok: res.ok,
      status: res.status,
      body,
      setCookie: res.headers.get("set-cookie") ?? undefined,
      durationMs: Date.now() - started,
    };
  } catch (err: any) {
    return {
      ok: false, status: 0, body: "",
      durationMs: Date.now() - started,
      error: err?.message ?? String(err),
    };
  } finally {
    clearTimeout(t);
  }
}

function extractSessionCookie(setCookie: string | undefined): string | null {
  if (!setCookie) return null;
  const first = setCookie.split(/,(?=[^ ]+=)/)[0];
  return first.split(";")[0]?.trim() || null;
}

async function devLogin(apiBase: string, userId: string): Promise<string> {
  const r = await timedFetch(`${apiBase}/api/auth/dev-login`, {
    method: "POST", body: { userId },
  });
  if (r.status !== 200) {
    throw new Error(`dev-login failed (HTTP ${r.status}): ${r.body.slice(0, 200)}`);
  }
  const cookie = extractSessionCookie(r.setCookie);
  if (!cookie) throw new Error("dev-login returned no Set-Cookie");
  return cookie;
}

function passOrFail(res: FetchResult, allow: number[]): { status: SmokeStatus; message?: string } {
  if (res.error) return { status: "fail", message: res.error };
  if (allow.includes(res.status)) return { status: "pass" };
  return { status: "fail", message: `HTTP ${res.status}` };
}

// ─── Page checks ─────────────────────────────────────────────────────────────

async function checkPages(webBase: string, paths: string[]): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  // Cap parallelism so we don't DoS the dev server.
  const concurrency = 8;
  let i = 0;
  async function worker() {
    while (i < paths.length) {
      const p = paths[i++];
      const r = await timedFetch(`${webBase}${p}`, { timeoutMs: 10000 });
      const verdict = passOrFail(r, [200]);
      if (verdict.status === "pass" && !/<div id="?root"?/i.test(r.body) && !/<body/i.test(r.body)) {
        verdict.status = "fail";
        verdict.message = "no <div id=root> in response";
      }
      out.push({
        category: "page", name: `page ${p}`, method: "GET", target: p,
        status: verdict.status, httpCode: r.status, durationMs: r.durationMs,
        message: verdict.message,
      });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out.sort((a, b) => a.target.localeCompare(b.target));
}

// ─── API checks ──────────────────────────────────────────────────────────────

// Persona priority for routes that name multiple roles in `requireRole(...)`.
// Pick the most-privileged persona we have a session for; the lower-priv
// personas exercise the same surface elsewhere via their own role-only routes.
const PERSONA_PRIORITY: SmokePersonaId[] = ["trustee", "admin", "doctor", "member"];

/** Map a route's required roles to the persona we should drive it under. */
function pickPersonaForRoute(
  r: DiscoveredApi,
  cookies: Partial<Record<SmokePersonaId, string>>,
): SmokePersonaId | null {
  // Public/auth-only routes: any logged-in persona will do; member is the
  // most-restricted, so it's the strongest test for "did we accidentally
  // require a higher role here?".
  if (r.auth === "public" || r.auth === "auth") {
    return cookies.member ? "member" : (PERSONA_PRIORITY.find((p) => cookies[p]) ?? null);
  }
  // Role-scoped: pick the most-privileged persona that matches one of the
  // route's declared roles (trustee > admin > doctor > member), so a route
  // declared as `requireRole("admin", "trustee")` runs under trustee — the
  // strongest authorization signal. Fall back to the most-privileged
  // available persona for unmappable roles like `requireRole("clinic")`
  // (admin/trustee will 403 and that 403 is allow-listed).
  const named = new Set(
    (r.roles ?? []).map((role) =>
      role === "administrator" || role === "shop_manager" ? "admin" : role,
    ),
  );
  for (const p of PERSONA_PRIORITY) {
    if (named.has(p) && cookies[p]) return p;
  }
  return PERSONA_PRIORITY.find((p) => cookies[p]) ?? null;
}

async function checkApis(
  apiBase: string,
  cookies: Partial<Record<SmokePersonaId, string>>,
  routes: DiscoveredApi[],
): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  // Keep concurrency low to stay under per-IP rate limiters that guard
  // /api/admin/*. Going higher gets us 429s that look like fails.
  const concurrency = 4;
  let i = 0;
  async function worker() {
    while (i < routes.length) {
      const r = routes[i++];
      const key = `${r.method} ${r.path}`;
      if (API_SKIP.has(key)) {
        out.push({
          category: "api", name: r.path, method: r.method, target: r.path,
          status: "skip", durationMs: 0, message: "intentionally skipped (stream/oauth)",
        });
        continue;
      }
      if (r.method !== "GET" && isDestructiveOrUnsafe(r)) {
        out.push({
          category: "api", name: r.path, method: r.method, target: r.path,
          status: "skip", durationMs: 0,
          message: "destructive/path-param route — not probed",
        });
        continue;
      }
      const persona = pickPersonaForRoute(r, cookies);
      const cookie = persona ? cookies[persona] : undefined;
      if (!cookie) {
        out.push({
          category: "api", name: r.path, method: r.method, target: r.path,
          status: "skip", durationMs: 0,
          message: "no test session available for required role",
        });
        continue;
      }
      // The smoke harness exists to catch crashes and silent-401s, not to
      // validate happy-path responses for every endpoint. Accept any non-
      // server-error response as "not a regression":
      //   200/201/204/304 — happy path
      //   400 / 422        — endpoint rejected our smoke input (params, body);
      //                       proves the route + auth pipeline is intact
      //   403               — ACL correctly denied the chosen persona (we may
      //                       have used a fallback persona for unmappable roles)
      //   404               — endpoint conditional / record not present
      //   405               — wrong method on a route the same path handles
      //                       differently elsewhere (still proves it's mounted)
      //   429               — rate limiter engaged (working as designed)
      // Reject 401 (silent auth bug — exactly what shipped Diane), 5xx,
      // and network timeouts. Per-route overrides can widen further.
      const defaultAllow = r.method === "GET"
        ? [200, 201, 204, 304, 400, 403, 404, 429]
        : [200, 201, 204, 304, 400, 403, 404, 405, 409, 422, 429];
      const allow = API_STATUS_OVERRIDES[key] ?? defaultAllow;
      // Send `{}` to non-GETs so we get a parsed-body validation error
      // rather than a "missing body" 500 from express.json strict mode.
      const body = r.method === "GET" ? undefined : {};
      const res = await timedFetch(`${apiBase}${r.path}`, {
        method: r.method, cookie, body, timeoutMs: 10000,
      });
      const verdict = passOrFail(res, allow);
      // Silent-401 trap: any auth-guarded route hitting our logged-in user
      // must NOT 401. That's exactly the bug class that shipped Diane.
      if (res.status === 401 && r.auth !== "public") {
        verdict.status = "fail";
        verdict.message = "silent 401 to authenticated user";
      }
      out.push({
        category: "api", name: r.path, method: r.method, target: r.path,
        status: verdict.status, httpCode: res.status, durationMs: res.durationMs,
        message: verdict.message, persona: persona ?? undefined,
      });
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out.sort((a, b) => a.target.localeCompare(b.target));
}

// ─── Diane regression ────────────────────────────────────────────────────────

async function checkDianeRegression(apiBase: string, cookie: string): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  let createdId: number | null = null;
  const t0 = Date.now();

  const list = await timedFetch(`${apiBase}/api/diane/conversations`, { cookie });
  out.push({
    category: "diane", name: "diane: list",
    method: "GET", target: "/api/diane/conversations",
    status: list.status === 200 ? "pass" : "fail",
    httpCode: list.status, durationMs: list.durationMs,
    message: list.status === 200 ? undefined : `HTTP ${list.status}`,
  });

  const create = await timedFetch(`${apiBase}/api/diane/conversations`, {
    method: "POST", cookie,
    body: { title: `[smoke] ${new Date().toISOString()}` },
  });
  const created = create.status === 201 || create.status === 200;
  out.push({
    category: "diane", name: "diane: create",
    method: "POST", target: "/api/diane/conversations",
    status: created ? "pass" : "fail",
    httpCode: create.status, durationMs: create.durationMs,
    message: created ? undefined : `HTTP ${create.status}`,
  });
  try { const j = JSON.parse(create.body); if (typeof j?.id === "number") createdId = j.id; } catch {}

  if (createdId !== null) {
    const msg = await timedFetch(
      `${apiBase}/api/diane/conversations/${createdId}/messages`,
      { method: "POST", cookie, body: { content: "ping" }, timeoutMs: 20000 },
    );
    out.push({
      category: "diane", name: "diane: post message (SSE)",
      method: "POST", target: "/api/diane/conversations/:id/messages",
      status: msg.status === 200 ? "pass" : "fail",
      httpCode: msg.status, durationMs: msg.durationMs,
      message: msg.status === 200 ? undefined : `HTTP ${msg.status}`,
    });
    const del = await timedFetch(`${apiBase}/api/diane/conversations/${createdId}`, {
      method: "DELETE", cookie,
    });
    out.push({
      category: "diane", name: "diane: delete (cleanup)",
      method: "DELETE", target: "/api/diane/conversations/:id",
      status: del.status === 204 || del.status === 200 ? "pass" : "fail",
      httpCode: del.status, durationMs: del.durationMs,
      message: del.status === 204 || del.status === 200 ? undefined : `HTTP ${del.status}`,
    });
  } else {
    for (const n of ["diane: post message (SSE)", "diane: delete (cleanup)"]) {
      out.push({
        category: "diane", name: n, method: "—", target: "/api/diane/conversations/:id",
        status: "skip", durationMs: 0, message: "no conversationId from create",
      });
    }
  }

  log(`Diane regression checked in ${Date.now() - t0}ms`);
  return out;
}

// ─── Curated mutation suite ──────────────────────────────────────────────────
// Real POST/PUT/PATCH/DELETE calls per persona. Each entry either targets an
// idempotent endpoint (so it's safe to re-run) or pairs a create with its
// own cleanup (so the smoke run leaves zero residue in the database).
//
// This is the layer that catches the bug class checkApis() can't: a handler
// that 200s on `{}` (validation error) but 500s on a real payload, or whose
// auth check passes but whose write path is broken. The Diane regression
// already covers /api/diane; everything below is the rest of the surface.

interface MutationStep {
  /** Display name shown in the report. */
  name: string;
  /** Persona that should drive the call. */
  persona: SmokePersonaId;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  /** Path or function returning a path (for cleanup of created resources). */
  path: string | ((ctx: MutationContext) => string | null);
  /** Body to send. Function form gets ctx for fixture injection. */
  body?: any | ((ctx: MutationContext) => any);
  /** Acceptable HTTP codes. Defaults to [200,201,204]. */
  allow?: number[];
  /**
   * If set, parses the JSON response and stores `result[storeAs]` on ctx
   * (or the whole body if `storePath` is "$"), so a later cleanup step can
   * reference the created id.
   */
  storeAs?: string;
  storePath?: string; // dot path into the response, default "id"
  /** If false, parent flow continues even when this step fails. */
  required?: boolean;
}

interface MutationFlow {
  name: string;
  persona: SmokePersonaId;
  steps: MutationStep[];
}

interface MutationContext {
  store: Record<string, any>;
}

function getByPath(obj: any, dotted: string): any {
  if (dotted === "$") return obj;
  return dotted.split(".").reduce((acc, k) => (acc == null ? acc : acc[k]), obj);
}

/**
 * Curated, low-risk mutating flows. Add entries here as the API surface
 * grows. Two rules:
 *   1. Every create MUST be paired with its own DELETE cleanup step.
 *   2. Every "naked" mutator MUST be idempotent (safe to call repeatedly
 *      from any persona without changing observable state for real users).
 */
const MUTATION_FLOWS: MutationFlow[] = [
  // ── member: idempotent self-service writes ────────────────────────────────
  {
    name: "member: notifications mark-all-read",
    persona: "member",
    steps: [{
      name: "POST /api/notifications/read-all",
      persona: "member",
      method: "POST",
      path: "/api/notifications/read-all",
      body: {},
      allow: [200, 204],
    }],
  },
  {
    name: "member: notification preferences upsert",
    persona: "member",
    steps: [{
      // Sending the documented defaults is a no-op write — keeps the smoke
      // member's row in a known-good state without changing observable
      // behavior for the real account.
      name: "PUT /api/notifications/preferences",
      persona: "member",
      method: "PUT",
      path: "/api/notifications/preferences",
      body: {
        protocolUpdate: true, newMessage: true, trainingMilestone: true,
        memberEnrolled: true, protocolApprovalRequest: true,
        agentTaskCompleted: true, researchUpdate: true, systemAlert: true,
      },
      allow: [200],
    }],
  },

  // ── member: bookmark add+remove (covers POST + DELETE on member-routes) ───
  {
    name: "member: bookmark add+remove",
    persona: "member",
    steps: [
      {
        name: "POST /api/my/bookmarks",
        persona: "member",
        method: "POST",
        path: "/api/my/bookmarks",
        // moduleId is a free-form string in storage.addBookmark; the [smoke-…]
        // namespace makes the row trivial to find + clean up if the DELETE
        // step ever fails.
        body: {
          moduleId: `smoke-${Date.now()}`,
          notes: "[smoke] bookmark probe",
        },
        allow: [200, 201],
        storeAs: "bookmarkModuleId",
        storePath: "moduleId",
        required: true,
      },
      {
        name: "DELETE /api/my/bookmarks/:moduleId (cleanup)",
        persona: "member",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.bookmarkModuleId
            ? `/api/my/bookmarks/${encodeURIComponent(ctx.store.bookmarkModuleId)}`
            : null,
        allow: [200, 204],
      },
    ],
  },

  // ── doctor: full create→delete lifecycle on a doctor-owned record ─────────
  {
    name: "doctor: vitality assessment create+delete",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/vitality/assessments",
        persona: "doctor",
        method: "POST",
        path: "/api/vitality/assessments",
        body: {
          memberId: "smoke-test-member",
          memberName: "[smoke] Vitality Probe",
          notes: `[smoke] ${new Date().toISOString()}`,
        },
        allow: [200, 201],
        storeAs: "vitalityId",
        storePath: "assessment.id",
        required: true,
      },
      {
        name: "DELETE /api/vitality/assessments/:id (cleanup)",
        persona: "doctor",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.vitalityId ? `/api/vitality/assessments/${ctx.store.vitalityId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── doctor: lab-order create+update+delete (bloodwork-routes.ts) ─────────
  // dryRun:true keeps the order in `draft` status so the Rupa Health side
  // effect in the POST handler is skipped — pure DB write we then clean up.
  {
    name: "doctor: lab-order create+put+delete",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/doctor/lab-orders",
        persona: "doctor",
        method: "POST",
        path: "/api/doctor/lab-orders",
        body: {
          memberId: "smoke-test-member",
          memberName: "[smoke] Lab Order Probe",
          panels: ["smoke-cbc"],
          notes: `[smoke] ${new Date().toISOString()}`,
          dryRun: true,
        },
        allow: [200, 201],
        storeAs: "labOrderId",
        storePath: "order.id",
        required: true,
      },
      {
        name: "PUT /api/doctor/lab-orders/:id",
        persona: "doctor",
        method: "PUT",
        path: (ctx) =>
          ctx.store.labOrderId ? `/api/doctor/lab-orders/${ctx.store.labOrderId}` : null,
        body: { status: "cancelled", notes: "[smoke] updated via PUT" },
        allow: [200],
      },
      {
        name: "DELETE /api/doctor/lab-orders/:id (cleanup)",
        persona: "doctor",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.labOrderId ? `/api/doctor/lab-orders/${ctx.store.labOrderId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── doctor: lab-result create+update+delete (bloodwork-routes.ts) ────────
  {
    name: "doctor: lab-result create+put+delete",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/doctor/lab-results",
        persona: "doctor",
        method: "POST",
        path: "/api/doctor/lab-results",
        body: {
          memberId: "smoke-test-member",
          memberName: "[smoke] Lab Result Probe",
          testName: "[smoke] CBC",
          category: "hematology",
          value: "5.0",
          unit: "x10^9/L",
          status: "normal",
          notes: `[smoke] ${new Date().toISOString()}`,
        },
        allow: [200, 201],
        storeAs: "labResultId",
        storePath: "result.id",
        required: true,
      },
      {
        name: "PUT /api/doctor/lab-results/:id",
        persona: "doctor",
        method: "PUT",
        path: (ctx) =>
          ctx.store.labResultId ? `/api/doctor/lab-results/${ctx.store.labResultId}` : null,
        body: { value: "5.1", notes: "[smoke] updated via PUT" },
        allow: [200],
      },
      {
        name: "DELETE /api/doctor/lab-results/:id (cleanup)",
        persona: "doctor",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.labResultId ? `/api/doctor/lab-results/${ctx.store.labResultId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── doctor: saved-panel create+update+delete (bloodwork-routes.ts) ───────
  {
    name: "doctor: saved-panel create+put+delete",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/doctor/saved-panels",
        persona: "doctor",
        method: "POST",
        path: "/api/doctor/saved-panels",
        body: {
          name: `[smoke] panel ${new Date().toISOString()}`,
          description: "Auto-generated by smoke-tests.",
          testList: [
            { testName: "[smoke] CBC", category: "hematology", unit: "x10^9/L" },
          ],
        },
        allow: [200, 201],
        storeAs: "savedPanelId",
        storePath: "panel.id",
        required: true,
      },
      {
        name: "PUT /api/doctor/saved-panels/:id",
        persona: "doctor",
        method: "PUT",
        path: (ctx) =>
          ctx.store.savedPanelId ? `/api/doctor/saved-panels/${ctx.store.savedPanelId}` : null,
        body: { description: "[smoke] updated via PUT" },
        allow: [200],
      },
      {
        name: "DELETE /api/doctor/saved-panels/:id (cleanup)",
        persona: "doctor",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.savedPanelId ? `/api/doctor/saved-panels/${ctx.store.savedPanelId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── doctor: plasma device create + soft-delete (plasma-device-routes.ts) ─
  // No DELETE handler exists for plasma devices, but the PATCH accepts arbitrary
  // body fields and the GET list filters by isActive — so flipping isActive=false
  // is the documented soft-delete cleanup path. Serial number is namespaced so a
  // failed cleanup is easy to spot/scrub in ops.
  {
    name: "doctor: plasma device create+soft-delete",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/plasma/devices",
        persona: "doctor",
        method: "POST",
        path: "/api/plasma/devices",
        body: {
          name: "[smoke] Plasma Probe",
          serialNumber: `SMOKE-${Date.now()}`,
          connectionType: "audio_output",
          notes: `[smoke] ${new Date().toISOString()}`,
        },
        allow: [200, 201],
        storeAs: "plasmaDeviceId",
        storePath: "id",
        required: true,
      },
      {
        name: "PATCH /api/plasma/devices/:id (soft-delete cleanup)",
        persona: "doctor",
        method: "PATCH",
        path: (ctx) =>
          ctx.store.plasmaDeviceId ? `/api/plasma/devices/${ctx.store.plasmaDeviceId}` : null,
        body: { isActive: false, notes: "[smoke] cleanup" },
        allow: [200],
      },
    ],
  },

  // ── doctor: plasma session create→start→complete→delete (lifecycle) ──────
  // Empty-body smoke probes against POST/PATCH .../start /complete only prove
  // the routes are reachable; they don't catch handler regressions like the
  // device-counter rollback or the start→in_progress status transition. This
  // flow drives the full session lifecycle end-to-end and then deletes the
  // row via the dedicated DELETE handler so the device totals stay clean.
  // Title/notes are namespaced "[smoke]" so any leak is trivial to scrub.
  {
    name: "doctor: plasma session lifecycle (create→start→complete→delete)",
    persona: "doctor",
    steps: [
      {
        name: "POST /api/plasma/sessions",
        persona: "doctor",
        method: "POST",
        path: "/api/plasma/sessions",
        body: {
          protocolName: `[smoke] session ${new Date().toISOString()}`,
          waveformType: "square",
          plannedDurationMinutes: 1,
          intensityLevel: 25,
          practitionerNotes: "[smoke] auto-generated; cleaned up immediately",
        },
        allow: [200, 201],
        storeAs: "plasmaSessionId",
        storePath: "id",
        required: true,
      },
      {
        name: "PATCH /api/plasma/sessions/:id/start",
        persona: "doctor",
        method: "PATCH",
        path: (ctx) =>
          ctx.store.plasmaSessionId
            ? `/api/plasma/sessions/${ctx.store.plasmaSessionId}/start`
            : null,
        body: {},
        allow: [200],
      },
      {
        name: "PATCH /api/plasma/sessions/:id/complete",
        persona: "doctor",
        method: "PATCH",
        path: (ctx) =>
          ctx.store.plasmaSessionId
            ? `/api/plasma/sessions/${ctx.store.plasmaSessionId}/complete`
            : null,
        body: {
          memberFeedback: "[smoke] no member; harness completion",
          outcomeRating: 3,
          durationMinutes: 1,
        },
        allow: [200],
      },
      {
        name: "DELETE /api/plasma/sessions/:id (cleanup)",
        persona: "doctor",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.plasmaSessionId
            ? `/api/plasma/sessions/${ctx.store.plasmaSessionId}`
            : null,
        allow: [200, 204],
      },
    ],
  },

  // ── admin: idempotent + full lifecycle through the agent-task CRUD ────────
  {
    name: "admin: sentinel notifications mark-all-read",
    persona: "admin",
    steps: [{
      name: "POST /api/sentinel/notifications/read-all",
      persona: "admin",
      method: "POST",
      path: "/api/sentinel/notifications/read-all",
      body: {},
      allow: [200, 204],
    }],
  },
  {
    name: "admin: agent-task create+patch+delete",
    persona: "admin",
    steps: [
      {
        name: "POST /api/agent-tasks",
        persona: "admin",
        method: "POST",
        path: "/api/agent-tasks",
        body: {
          agentId: "smoke-harness",
          division: "engineering",
          title: `[smoke] mutation probe ${new Date().toISOString()}`,
          description: "Auto-generated by smoke-tests; cleaned up immediately.",
          status: "pending",
        },
        allow: [200, 201],
        storeAs: "taskId",
        storePath: "id",
        required: true,
      },
      {
        name: "PUT /api/agent-tasks/:id",
        persona: "admin",
        method: "PUT",
        path: (ctx) => ctx.store.taskId ? `/api/agent-tasks/${ctx.store.taskId}` : null,
        body: { status: "in_progress", progress: 50 },
        allow: [200],
      },
      {
        name: "PATCH /api/agent-tasks/:id",
        persona: "admin",
        method: "PATCH",
        path: (ctx) => ctx.store.taskId ? `/api/agent-tasks/${ctx.store.taskId}` : null,
        body: { status: "completed", progress: 100 },
        allow: [200],
      },
      {
        name: "DELETE /api/agent-tasks/:id (cleanup)",
        persona: "admin",
        method: "DELETE",
        path: (ctx) => ctx.store.taskId ? `/api/agent-tasks/${ctx.store.taskId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── admin: legal document create+patch+delete (member-routes.ts) ─────────
  {
    name: "admin: legal document create+patch+delete",
    persona: "admin",
    steps: [
      {
        name: "POST /api/legal/documents",
        persona: "admin",
        method: "POST",
        path: "/api/legal/documents",
        body: {
          title: `[smoke] legal probe ${new Date().toISOString()}`,
          docType: "compliance",
          status: "draft",
          description: "Auto-generated by smoke-tests; cleaned up immediately.",
          createdBy: "SMOKE-TESTS",
        },
        allow: [200, 201],
        storeAs: "legalDocId",
        storePath: "id",
        required: true,
      },
      {
        name: "PATCH /api/legal/documents/:id",
        persona: "admin",
        method: "PATCH",
        path: (ctx) =>
          ctx.store.legalDocId ? `/api/legal/documents/${ctx.store.legalDocId}` : null,
        body: { status: "review", notes: "[smoke] updated via PATCH" },
        allow: [200],
      },
      {
        name: "DELETE /api/legal/documents/:id (cleanup)",
        persona: "admin",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.legalDocId ? `/api/legal/documents/${ctx.store.legalDocId}` : null,
        allow: [200, 204],
      },
    ],
  },

  // ── admin: contracts PATCH reachability (contract-routes.ts) ─────────────
  // Contracts are created via the SignNow flow, not a POST endpoint, so
  // there's no clean create+delete pair. Instead we send a *valid* status
  // payload against a deliberately non-existent id — that exercises the
  // status enum validator, the requireRole guard, AND the storage update
  // path. A real contract returns 200; a missing one returns 404. Either
  // proves the handler ran end-to-end (vs. the empty-body API smoke which
  // would only get a 400). Set SMOKE_CONTRACT_ID to an existing fixture
  // id in environments that have one, otherwise the 404 path is fine.
  {
    name: "admin: contracts PATCH reachability",
    persona: "admin",
    steps: [{
      name: "PATCH /api/contracts/:id",
      persona: "admin",
      method: "PATCH",
      path: `/api/contracts/${process.env.SMOKE_CONTRACT_ID ?? "smoke-nonexistent"}`,
      body: { status: "pending" },
      allow: [200, 404],
    }],
  },

  // ── trustee: same surface, separate persona so the per-role row is real ───
  {
    name: "trustee: agent-task create+delete",
    persona: "trustee",
    steps: [
      {
        name: "POST /api/agent-tasks",
        persona: "trustee",
        method: "POST",
        path: "/api/agent-tasks",
        body: {
          agentId: "smoke-harness",
          division: "engineering",
          title: `[smoke trustee] mutation probe ${new Date().toISOString()}`,
          status: "pending",
        },
        allow: [200, 201, 403],
        storeAs: "taskId",
        storePath: "id",
        required: true,
      },
      {
        name: "DELETE /api/agent-tasks/:id (cleanup)",
        persona: "trustee",
        method: "DELETE",
        path: (ctx) => ctx.store.taskId ? `/api/agent-tasks/${ctx.store.taskId}` : null,
        allow: [200, 204, 403, 404],
      },
    ],
  },

  // Trustee mirrors the admin legal-document lifecycle so the per-role
  // breakdown reflects real trustee mutation traffic, not just GETs.
  {
    name: "trustee: legal document create+delete",
    persona: "trustee",
    steps: [
      {
        name: "POST /api/legal/documents",
        persona: "trustee",
        method: "POST",
        path: "/api/legal/documents",
        body: {
          title: `[smoke trustee] legal probe ${new Date().toISOString()}`,
          docType: "compliance",
          status: "draft",
          description: "Auto-generated by smoke-tests; cleaned up immediately.",
          createdBy: "SMOKE-TESTS",
        },
        allow: [200, 201, 403],
        storeAs: "legalDocId",
        storePath: "id",
        required: true,
      },
      {
        name: "DELETE /api/legal/documents/:id (cleanup)",
        persona: "trustee",
        method: "DELETE",
        path: (ctx) =>
          ctx.store.legalDocId ? `/api/legal/documents/${ctx.store.legalDocId}` : null,
        allow: [200, 204, 403, 404],
      },
    ],
  },
];

async function checkMutations(
  apiBase: string,
  cookies: Partial<Record<SmokePersonaId, string>>,
): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  for (const flow of MUTATION_FLOWS) {
    const ctx: MutationContext = { store: {} };
    let aborted = false;
    for (const step of flow.steps) {
      const cookie = cookies[step.persona];
      if (!cookie) {
        out.push({
          category: "mutation", name: `${flow.name} → ${step.name}`,
          method: step.method,
          target: typeof step.path === "string" ? step.path : "(dynamic)",
          status: "skip", durationMs: 0,
          message: `no ${step.persona} session available`,
          persona: step.persona,
        });
        if (step.required !== false) aborted = true;
        if (aborted) break;
        continue;
      }
      const path = typeof step.path === "function" ? step.path(ctx) : step.path;
      if (!path) {
        out.push({
          category: "mutation", name: `${flow.name} → ${step.name}`,
          method: step.method, target: "(unresolved)",
          status: "skip", durationMs: 0,
          message: "prior step did not produce required id",
          persona: step.persona,
        });
        continue;
      }
      const body = typeof step.body === "function" ? step.body(ctx) : step.body;
      const res = await timedFetch(`${apiBase}${path}`, {
        method: step.method, cookie, body, timeoutMs: 12000,
      });
      const allow = step.allow ?? [200, 201, 204];
      // Silent-401 trap mirrors checkApis: an authenticated mutation must
      // never come back as a 401 — that's exactly the Diane bug class.
      const silent401 = res.status === 401;
      const verdict = silent401
        ? { status: "fail" as SmokeStatus, message: "silent 401 to authenticated user" }
        : passOrFail(res, allow);
      out.push({
        category: "mutation", name: `${flow.name} → ${step.name}`,
        method: step.method, target: path,
        status: verdict.status, httpCode: res.status, durationMs: res.durationMs,
        message: verdict.message, persona: step.persona,
      });
      if (step.storeAs) {
        try {
          const parsed = JSON.parse(res.body);
          const v = getByPath(parsed, step.storePath ?? "id");
          if (v != null) ctx.store[step.storeAs] = v;
        } catch {}
      }
      if (verdict.status === "fail" && step.required !== false) {
        aborted = true;
      }
      if (aborted) {
        // Skip everything after a required-step failure EXCEPT cleanup-style
        // DELETEs, which we still want to attempt to keep the DB tidy.
        const remaining = flow.steps.slice(flow.steps.indexOf(step) + 1);
        for (const later of remaining) {
          if (later.method === "DELETE" && later.name.toLowerCase().includes("cleanup")) {
            const cookie2 = cookies[later.persona];
            const path2 = typeof later.path === "function" ? later.path(ctx) : later.path;
            if (cookie2 && path2) {
              const r2 = await timedFetch(`${apiBase}${path2}`, {
                method: "DELETE", cookie: cookie2, timeoutMs: 8000,
              });
              out.push({
                category: "mutation", name: `${flow.name} → ${later.name}`,
                method: "DELETE", target: path2,
                status: r2.status < 500 ? "pass" : "fail",
                httpCode: r2.status, durationMs: r2.durationMs,
                persona: later.persona,
                message: "best-effort cleanup after prior failure",
              });
            }
          }
        }
        break;
      }
    }
  }
  return out;
}

// ─── Optional Playwright pass ────────────────────────────────────────────────
// Visits each page in a real browser, captures uncaught console errors, and
// fails the page when any are seen. Loaded lazily so the HTTP harness has no
// runtime dependency on Playwright when --browser isn't requested.

async function checkBrowser(
  webBase: string,
  apiBase: string,
  testUserId: string,
  paths: string[],
): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  let chromium: any;
  try {
    ({ chromium } = await import("playwright"));
  } catch (err: any) {
    return [{
      category: "browser", name: "browser: playwright",
      target: "(load)", status: "skip", durationMs: 0,
      message: `playwright not installed: ${err?.message ?? err}`,
    }];
  }

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const ctx = await browser.newContext();
    // Dev-login once and reuse the cookie across pages.
    try {
      const r = await fetch(`${apiBase}/api/auth/dev-login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: testUserId }),
      });
      const setCookie = r.headers.get("set-cookie");
      const pair = setCookie?.split(/,(?=[^ ]+=)/)[0]?.split(";")[0]?.trim();
      if (pair) {
        const [name, value] = pair.split("=");
        const url = new URL(webBase);
        await ctx.addCookies([{
          name, value, domain: url.hostname, path: "/",
          httpOnly: false, secure: url.protocol === "https:",
          sameSite: "Lax",
        }]);
      }
    } catch {}

    const page = await ctx.newPage();
    for (const p of paths) {
      const errors: string[] = [];
      page.on("pageerror", (e: Error) => errors.push(`pageerror: ${e.message}`));
      const onConsole = (msg: any) => {
        if (msg.type() === "error") errors.push(`console.error: ${msg.text().slice(0, 240)}`);
      };
      page.on("console", onConsole);

      const t0 = Date.now();
      let httpCode = 0;
      let failMsg: string | undefined;
      try {
        const res = await page.goto(`${webBase}${p}`, {
          waitUntil: "domcontentloaded", timeout: 15000,
        });
        httpCode = res?.status() ?? 0;
        // Give React a beat to mount + log any errors.
        await page.waitForTimeout(700);
        if (httpCode >= 500) failMsg = `HTTP ${httpCode}`;
        else if (errors.length > 0) failMsg = errors.slice(0, 3).join(" | ");
      } catch (err: any) {
        failMsg = `nav error: ${err?.message ?? err}`;
      } finally {
        page.removeAllListeners("pageerror");
        page.removeAllListeners("console");
      }
      out.push({
        category: "browser", name: `browser ${p}`,
        method: "GET", target: p,
        status: failMsg ? "fail" : "pass",
        httpCode, durationMs: Date.now() - t0,
        message: failMsg,
      });
    }
  } finally {
    await browser.close();
  }
  return out.sort((a, b) => a.target.localeCompare(b.target));
}

// ─── Course Catalog content assertions (Task #489) ───────────────────────────
// The /training catalog is gated behind member login, so it could not be
// screenshot-verified when it shipped — only the backend endpoints/types were.
// This pass logs in as the member persona, loads /training, and asserts the
// data-derived UI actually renders: department groups, track cards (with
// module counts + difficulty), search filtering, and the Track detail dialog.
// It catches regressions a console-error-only browser pass can't see (e.g. a
// catalog that renders empty because a query shape or grouping reducer broke).

export async function checkCourseCatalog(
  webBase: string,
  apiBase: string,
  testUserId: string,
): Promise<SmokeCheck[]> {
  const out: SmokeCheck[] = [];
  const push = (
    name: string,
    status: SmokeStatus,
    t0: number,
    message?: string,
  ) =>
    out.push({
      category: "browser", name, method: "GET", target: "/training",
      status, durationMs: Date.now() - t0, message, persona: "member",
    });

  let chromium: any;
  try {
    ({ chromium } = await import("playwright"));
  } catch (err: any) {
    return [{
      category: "browser", name: "catalog: playwright",
      target: "/training", status: "skip", durationMs: 0,
      message: `playwright not installed: ${err?.message ?? err}`,
      persona: "member",
    }];
  }

  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const ctx = await browser.newContext();
    // Dev-login as the member persona and inject the session cookie so the
    // gated /training page loads as an authenticated member.
    try {
      const r = await fetch(`${apiBase}/api/auth/dev-login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: testUserId }),
      });
      const setCookie = r.headers.get("set-cookie");
      const pair = setCookie?.split(/,(?=[^ ]+=)/)[0]?.split(";")[0]?.trim();
      if (!pair) {
        return [{
          category: "browser", name: "catalog: dev-login",
          target: "/training", status: "fail", durationMs: 0,
          message: "dev-login returned no Set-Cookie for member persona",
          persona: "member",
        }];
      }
      const [name, value] = pair.split("=");
      const url = new URL(webBase);
      await ctx.addCookies([{
        name, value, domain: url.hostname, path: "/",
        httpOnly: false, secure: url.protocol === "https:", sameSite: "Lax",
      }]);
    } catch (err: any) {
      return [{
        category: "browser", name: "catalog: dev-login",
        target: "/training", status: "fail", durationMs: 0,
        message: `dev-login failed: ${err?.message ?? err}`, persona: "member",
      }];
    }

    const page = await ctx.newPage();

    // 1) Page loads (authenticated) and the Training Hub header renders.
    {
      const t0 = Date.now();
      try {
        const res = await page.goto(`${webBase}/training`, {
          waitUntil: "domcontentloaded", timeout: 20000,
        });
        const code = res?.status() ?? 0;
        if (code >= 400) {
          push("catalog: page loads", "fail", t0, `HTTP ${code}`);
          return out;
        }
        // /training is wrapped in <ProtectedRoute>, which redirects to /login
        // when the in-browser auth check fails. The SPA's auth check uses a
        // RELATIVE `/api/auth/user` fetch, so it only succeeds when the SPA and
        // the API share an origin. When web and api are SPLIT origins (e.g. raw
        // vite :5173 with the API on :5000) that fetch can't reach the API, so a
        // /login redirect there is an environment limitation, not a regression —
        // we SKIP. But when web and api share the SAME origin (a unified origin
        // that co-serves the SPA + /api, e.g. the proxied dev domain), a /login
        // redirect IS a real auth/session/ProtectedRoute regression and must
        // FAIL. We decide which based on whether the origins match.
        const sameOrigin = (() => {
          try { return new URL(webBase).origin === new URL(apiBase).origin; }
          catch { return false; }
        })();
        await page.waitForSelector(
          '[data-testid="text-page-title"], [data-testid="input-username"], [data-testid="input-email"], form',
          { timeout: 15000 },
        );
        const authed = await page.locator('[data-testid="text-page-title"]').count();
        const onLogin = /\/login(\?|$)/.test(page.url());
        if (!authed || onLogin) {
          if (sameOrigin) {
            push("catalog: page loads", "fail", t0,
              `unified origin but not authenticated (landed on ${page.url()}) — ` +
              `auth/session or ProtectedRoute regression`);
          } else {
            push("catalog: page loads", "skip", t0,
              `split origin (web=${new URL(webBase).origin} api=${new URL(apiBase).origin}); ` +
              `in-browser auth can't reach the API (landed on ${page.url()}) — ` +
              `point web+api at a unified origin to run catalog asserts`);
          }
          return out;
        }
        push("catalog: page loads", "pass", t0);
      } catch (err: any) {
        push("catalog: page loads", "fail", t0, `nav/title error: ${err?.message ?? err}`);
        return out;
      }
    }

    // The catalog section only renders when at least one track exists. Wait a
    // beat for the data queries to settle, then detect whether the catalog is
    // present. With no tracks seeded we skip (not fail) the content asserts —
    // an empty DB isn't a UI regression.
    let hasCatalog = false;
    {
      const t0 = Date.now();
      try {
        await page.waitForSelector(
          '[data-testid^="card-track-"], [data-testid="badge-catalog-counts"]',
          { timeout: 8000 },
        );
        hasCatalog = (await page.locator('[data-testid^="card-track-"]').count()) > 0;
      } catch {
        hasCatalog = false;
      }
      if (!hasCatalog) {
        push("catalog: tracks present", "skip", t0, "no tracks seeded — content asserts skipped");
        return out;
      }
      push("catalog: tracks present", "pass", t0);
    }

    // 2) Department groups render (the grouping reducer produced sections).
    {
      const t0 = Date.now();
      try {
        const depts = await page.locator('[data-testid^="department-"]').count();
        if (depts > 0) push("catalog: department groups", "pass", t0, `${depts} department group(s)`);
        else push("catalog: department groups", "fail", t0, "no [data-testid^=department-] sections rendered");
      } catch (err: any) {
        push("catalog: department groups", "fail", t0, err?.message ?? String(err));
      }
    }

    // 3) Track cards expose module counts + difficulty (and hours when set).
    {
      const t0 = Date.now();
      try {
        const firstCard = page.locator('[data-testid^="card-track-"]').first();
        const cardText = (await firstCard.innerText()).toLowerCase();
        const hasModuleCount = /\d+\s+modules/.test(cardText);
        const hasDifficulty = /beginner|intermediate|advanced/.test(cardText);
        // Hours are optional (only shown when estimatedDuration parses > 0).
        if (hasModuleCount && hasDifficulty) {
          const hasHours = /~[\d.]+h/.test(cardText);
          push("catalog: track card metadata", "pass", t0,
            `module count + difficulty present${hasHours ? " + hours" : ""}`);
        } else {
          push("catalog: track card metadata", "fail", t0,
            `missing ${!hasModuleCount ? "module count" : ""}${!hasModuleCount && !hasDifficulty ? " & " : ""}${!hasDifficulty ? "difficulty" : ""}`);
        }
      } catch (err: any) {
        push("catalog: track card metadata", "fail", t0, err?.message ?? String(err));
      }
    }

    // 4) Track cards show per-track progress (a "Progress" label + a percentage
    //    plus the progress bar). This is derived from the member's completed
    //    modules, so it catches a broken progress query/calc that the metadata
    //    asserts above can't see.
    {
      const t0 = Date.now();
      try {
        const firstCard = page.locator('[data-testid^="card-track-"]').first();
        const cardText = (await firstCard.innerText()).toLowerCase();
        const hasProgressLabel = cardText.includes("progress");
        const pctMatch = cardText.match(/(\d+)%/);
        const hasBar = (await firstCard.locator('[role="progressbar"], [data-testid*="progress"]').count()) > 0;
        if (hasProgressLabel && pctMatch && hasBar) {
          push("catalog: track card progress", "pass", t0,
            `progress ${pctMatch[1]}% shown with bar`);
        } else {
          push("catalog: track card progress", "fail", t0,
            `missing ${!hasProgressLabel ? "progress label " : ""}${!pctMatch ? "percentage " : ""}${!hasBar ? "progress bar" : ""}`.trim());
        }
      } catch (err: any) {
        push("catalog: track card progress", "fail", t0, err?.message ?? String(err));
      }
    }

    // 5) Search filtering narrows the data-derived list. Type a nonsense query
    //    → expect the empty-state (all cards filtered out); clear → cards return.
    {
      const t0 = Date.now();
      try {
        const before = await page.locator('[data-testid^="card-track-"]').count();
        const search = page.locator('[data-testid="input-search-training"]');
        await search.fill("zzzzz-no-such-track-zzzzz");
        await page.waitForFunction(
          () => document.querySelectorAll('[data-testid^="card-track-"]').length === 0,
          { timeout: 5000 },
        );
        await search.fill("");
        await page.waitForFunction(
          (n: number) => document.querySelectorAll('[data-testid^="card-track-"]').length === n,
          before,
          { timeout: 5000 },
        );
        push("catalog: search filtering", "pass", t0,
          `filtered ${before} → 0 → ${before}`);
      } catch (err: any) {
        push("catalog: search filtering", "fail", t0,
          `search did not filter the catalog: ${err?.message ?? err}`);
      }
    }

    // 5) Track detail dialog opens when a card is clicked.
    {
      const t0 = Date.now();
      try {
        await page.locator('[data-testid^="card-track-"]').first().click();
        const dialog = page.locator('[data-testid="dialog-track-detail"]');
        await dialog.waitFor({ state: "visible", timeout: 8000 });
        const dialogText = (await dialog.innerText()).toLowerCase();
        if (dialogText.includes("curriculum")) {
          push("catalog: track detail dialog", "pass", t0);
        } else {
          push("catalog: track detail dialog", "fail", t0,
            "dialog opened but Curriculum section missing");
        }
      } catch (err: any) {
        push("catalog: track detail dialog", "fail", t0,
          `dialog did not open: ${err?.message ?? err}`);
      }
    }
  } finally {
    await browser.close();
  }
  return out;
}

// ─── Orchestration ───────────────────────────────────────────────────────────

let lastReport: SmokeReport | null = null;

export function getLastSmokeReport(): SmokeReport | null {
  return lastReport;
}

function resolvePersonaIds(opts: RunOptions): Record<SmokePersonaId, string> {
  const fromEnv = (k: SmokePersonaId): string | undefined =>
    process.env[`SMOKE_USER_${k.toUpperCase()}`];
  const out: Record<SmokePersonaId, string> = { ...DEFAULT_PERSONA_IDS };
  for (const k of Object.keys(DEFAULT_PERSONA_IDS) as SmokePersonaId[]) {
    const override = opts.personas?.[k] ?? fromEnv(k);
    if (override) out[k] = override;
  }
  // Back-compat: --user / opts.testUserId still controls the member persona.
  if (opts.testUserId) out.member = opts.testUserId;
  return out;
}

export async function runSmokeTests(opts: RunOptions = {}): Promise<SmokeReport> {
  const apiBase = (opts.apiBase ?? `http://localhost:${process.env.PORT ?? "5000"}`).replace(/\/$/, "");
  const webBase = (opts.webBase ?? process.env.SMOKE_WEB_BASE ?? "http://localhost:5173").replace(/\/$/, "");
  const personaIds = resolvePersonaIds(opts);
  const testUserId = personaIds.member;
  const trigger = opts.trigger ?? "manual";
  const startedAt = Date.now();

  // Pre-run sweep: reap any orphaned smoke rows from previous killed runs
  // before the new flows mutate state. No-op in production.
  let orphansReaped: SmokeOrphanReap[] | undefined;
  try {
    orphansReaped = await sweepSmokeOrphans();
    const totalReaped = orphansReaped.reduce((n, r) => n + r.deleted, 0);
    const errored = orphansReaped.filter((r) => r.error);
    if (totalReaped > 0 || errored.length > 0) {
      log(
        `pre-run sweep reaped ${totalReaped} orphan row(s)` +
          (errored.length ? ` (${errored.length} entity error(s))` : ""),
      );
    }
  } catch (err: any) {
    log(`pre-run sweep failed: ${err?.message ?? err}`);
    orphansReaped = [{ entity: "(sweep)", deleted: 0, error: err?.message ?? String(err) }];
  }

  const pageRoutes = discoverPageRoutes();
  // Cover the full authenticated surface — GET, POST, PUT, PATCH, DELETE.
  // Non-GETs are guarded by isDestructiveOrUnsafe() inside checkApis() so we
  // never blind-fire mutators against real records.
  const apiRoutes = discoverApiRoutes();

  log(
    `starting (${trigger}) api=${apiBase} web=${webBase} ` +
      `pages=${pageRoutes.length} apis=${apiRoutes.length} browser=${!!opts.browser}`,
  );

  const checks: SmokeCheck[] = [];

  // Log in every persona we have an id for — failures are recorded but don't
  // abort the run, so admin-only routes still get tested when member login
  // breaks (and vice versa).
  const cookies: Partial<Record<SmokePersonaId, string>> = {};
  await Promise.all(
    (Object.keys(personaIds) as SmokePersonaId[]).map(async (id) => {
      try {
        cookies[id] = await devLogin(apiBase, personaIds[id]);
      } catch (err: any) {
        checks.push({
          category: "api", name: `auth: dev-login (${id})`, method: "POST",
          target: "/api/auth/dev-login", status: "fail", durationMs: 0,
          message: `${id}: ${err?.message ?? String(err)}`, persona: id,
        });
      }
    }),
  );

  const memberCookie = cookies.member ?? null;
  if (Object.keys(cookies).length > 0) {
    const [pageChecks, apiChecks, dianeChecks, mutationChecks] = await Promise.all([
      checkPages(webBase, pageRoutes),
      checkApis(apiBase, cookies, apiRoutes),
      memberCookie
        ? checkDianeRegression(apiBase, memberCookie)
        : Promise.resolve<SmokeCheck[]>([{
            category: "diane", name: "diane regression", target: "/api/diane/conversations",
            status: "skip", durationMs: 0, message: "no member dev-login cookie",
          }]),
      // Curated POST/PUT/PATCH/DELETE flows per persona — catches handler-
      // level regressions checkApis() can't see (it only sends `{}` and
      // accepts validation errors as proof-of-reach).
      checkMutations(apiBase, cookies),
    ]);
    checks.push(...pageChecks, ...apiChecks, ...dianeChecks, ...mutationChecks);
  } else {
    checks.push(...(await checkPages(webBase, pageRoutes)));
    for (const r of apiRoutes) {
      checks.push({
        category: "api", name: r.path, method: r.method, target: r.path,
        status: "skip", durationMs: 0, message: "skipped — all dev-logins failed",
      });
    }
  }

  if (opts.browser) {
    try {
      checks.push(...(await checkBrowser(webBase, apiBase, testUserId, pageRoutes)));
    } catch (err: any) {
      checks.push({
        category: "browser", name: "browser: harness",
        target: "(run)", status: "fail", durationMs: 0,
        message: err?.message ?? String(err),
      });
    }
    // Course Catalog content assertions (Task #489): logs in as member and
    // verifies the gated /training catalog actually renders its data-derived UI.
    try {
      checks.push(...(await checkCourseCatalog(webBase, apiBase, testUserId)));
    } catch (err: any) {
      checks.push({
        category: "browser", name: "catalog: harness",
        target: "/training", status: "fail", durationMs: 0,
        message: err?.message ?? String(err), persona: "member",
      });
    }
  }

  const totals = {
    total: checks.length,
    passed: checks.filter((c) => c.status === "pass").length,
    failed: checks.filter((c) => c.status === "fail").length,
    skipped: checks.filter((c) => c.status === "skip").length,
  };

  // Per-role breakdown so a regression that only hits admin/doctor/trustee
  // surfaces is visible in the dashboard summary, not buried in 700+ rows.
  const personaTotals: Partial<Record<SmokePersonaId, SmokePersonaTotals>> = {};
  for (const c of checks) {
    if (!c.persona) continue;
    const p = (personaTotals[c.persona] ??= { total: 0, passed: 0, failed: 0, skipped: 0 });
    p.total++;
    if (c.status === "pass") p.passed++;
    else if (c.status === "fail") p.failed++;
    else p.skipped++;
  }

  const report: SmokeReport = {
    ranAt: new Date().toISOString(),
    trigger, apiBase, webBase, testUserId,
    durationMs: Date.now() - startedAt,
    totals, personaTotals, checks, orphansReaped, ok: totals.failed === 0,
  };
  lastReport = report;

  // Always persist a summary; layer a high-priority alert + Trustee notice on red.
  try {
    const title = `Smoke Tests ${report.ok ? "GREEN" : "RED"} (${trigger})`;
    const failedSummary = checks
      .filter((c) => c.status === "fail").slice(0, 12)
      .map((c) => `  • [${c.persona ?? "—"}] ${c.method ?? "GET"} ${c.target}: ${c.message ?? `HTTP ${c.httpCode}`}`)
      .join("\n");
    const personaSummary = (Object.keys(personaTotals) as SmokePersonaId[])
      .sort()
      .map((p) => {
        const t = personaTotals[p]!;
        return `  ${p.padEnd(8)} ${t.passed}/${t.total} pass · ${t.failed} fail · ${t.skipped} skip`;
      })
      .join("\n");
    // Surface orphan-sweep counts so a misbehaving cleanup step (e.g. a
    // mutation flow whose DELETE keeps failing and leaving rows behind)
    // shows up directly in the summary, not buried in the next dashboard
    // anomaly report. Non-zero counts are normal after a killed run; a
    // steadily growing count run-over-run is the signal to investigate.
    const reapedRows = (orphansReaped ?? []).filter((r) => r.deleted > 0 || r.error);
    const totalReaped = (orphansReaped ?? []).reduce((n, r) => n + r.deleted, 0);
    const orphanSummary = reapedRows.length
      ? reapedRows
          .map((r) => `  ${r.entity.padEnd(22)} ${r.deleted}` + (r.error ? `  ⚠ ${r.error}` : ""))
          .join("\n")
      : "";

    const message = [
      `Trigger: ${trigger}`,
      `Total: ${totals.total} | Pass: ${totals.passed} | Fail: ${totals.failed} | Skip: ${totals.skipped}`,
      `Duration: ${report.durationMs}ms`,
      orphansReaped !== undefined ? `Orphan rows reaped (pre-run): ${totalReaped}` : "",
      personaSummary ? `\nPer-role breakdown:\n${personaSummary}` : "",
      orphanSummary ? `\nOrphan sweep details:\n${orphanSummary}` : "",
      failedSummary ? `\nFailed checks:\n${failedSummary}` : "",
    ].filter(Boolean).join("\n");

    await db.insert(sentinelNotifications).values({
      type: "system_alert", title, message,
      agentId: "SMOKE-TESTS", division: "engineering",
      priority: report.ok ? 3 : 1,
    });

    if (!report.ok && (opts.emitSentinelOnRed ?? true)) {
      try {
        await sendToTrustee("SMOKE-TESTS", `🛑 Smoke tests RED\n${message}`, "high");
      } catch (err: any) {
        log(`sendToTrustee failed: ${err?.message ?? err}`);
      }
    }
  } catch (err: any) {
    log(`failed to persist summary notification: ${err?.message ?? err}`);
  }

  log(`done in ${report.durationMs}ms — ${totals.passed} pass / ${totals.failed} fail / ${totals.skipped} skip`);
  return report;
}
