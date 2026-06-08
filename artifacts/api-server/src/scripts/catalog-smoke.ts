#!/usr/bin/env tsx
/**
 * Focused runner for the Course Catalog browser check (Task #489).
 *
 * Logs in as the member persona via /api/auth/dev-login, loads /training in a
 * real browser, and asserts the data-derived Course Catalog renders:
 * department groups, track cards (module counts + difficulty + hours), search
 * filtering, and the Track detail dialog.
 *
 * Unlike the full smoke suite, this runs ONLY the catalog assertions so it
 * finishes in seconds. It needs a UNIFIED origin where the SPA and /api share
 * a host — e.g. the api-server artifact instance that co-serves both (the
 * proxied dev domain). Pointed at split origins (raw vite :5173 + api :5000)
 * the in-browser auth check can't reach the API, so /training redirects to
 * /login and the check SKIPs (not fails).
 *
 * Usage:
 *   tsx artifacts/api-server/src/scripts/catalog-smoke.ts \
 *     [--web https://<dev-domain>] [--api https://<dev-domain>] [--user <uuid>]
 *
 * Defaults: --web/--api fall back to https://$REPLIT_DEV_DOMAIN when set,
 * otherwise http://localhost:5173 / http://localhost:5000.
 *
 * Exit code 0 = no failures (passes or skips); 1 = at least one failure.
 */
import "dotenv/config";

function arg(name: string): string | undefined {
  const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  const tok = process.argv[i];
  if (tok.includes("=")) return tok.split("=").slice(1).join("=");
  return process.argv[i + 1];
}

async function main() {
  const devDomain = process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : undefined;
  const webBase = (arg("web") ?? process.env.SMOKE_WEB_BASE ?? devDomain ?? "http://localhost:5173").replace(/\/$/, "");
  const apiBase = (arg("api") ?? process.env.SMOKE_API_BASE ?? devDomain ?? "http://localhost:5000").replace(/\/$/, "");
  // Default member persona id matches DEFAULT_PERSONA_IDS.member in the harness.
  const testUserId = arg("user") ?? process.env.SMOKE_USER_MEMBER ?? "aaf23c41-0bb0-4c67-9f99-48d16dbcd19d";

  const { checkCourseCatalog } = await import("../services/smoke-tests");
  console.log(`[catalog] web=${webBase} api=${apiBase} user=${testUserId}`);
  const checks = await checkCourseCatalog(webBase, apiBase, testUserId);

  console.log("\n=== Course Catalog Check ===");
  for (const c of checks) {
    const icon = c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : "·";
    const note = c.message ? ` — ${c.message}` : "";
    console.log(`  ${icon} [${c.status.toUpperCase().padEnd(4)}] ${c.name}${note}`);
  }
  const failed = checks.filter((c) => c.status === "fail").length;
  const passed = checks.filter((c) => c.status === "pass").length;
  const skipped = checks.filter((c) => c.status === "skip").length;
  console.log(`\n${passed} pass · ${failed} fail · ${skipped} skip`);
  console.log(failed === 0 ? "GREEN — no catalog failures" : "RED — catalog failures detected");
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("Catalog smoke runner crashed:", err);
  process.exit(1);
});
