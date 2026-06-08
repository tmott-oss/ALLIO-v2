#!/usr/bin/env tsx
/**
 * CLI runner for the smoke-test harness (Task #244).
 *
 * Usage:
 *   tsx artifacts/api-server/src/scripts/smoke-tests.ts \
 *     [--api http://localhost:5000] [--web http://localhost:5173] [--user <uuid>]
 *
 * Exit code 0 = all green; 1 = at least one red.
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
  const apiBase = arg("api") ?? process.env.SMOKE_API_BASE ?? "http://localhost:5000";
  const webBase = arg("web") ?? process.env.SMOKE_WEB_BASE ?? "http://localhost:5173";
  const testUserId = arg("user");
  const triggerArg = arg("trigger") ?? "cli";
  const allowedTriggers = ["manual", "scheduled", "deploy", "cli"] as const;
  type Trigger = (typeof allowedTriggers)[number];
  const trigger: Trigger = (allowedTriggers as readonly string[]).includes(triggerArg)
    ? (triggerArg as Trigger)
    : "cli";

  // Dev-only guardrail: the harness uses /api/auth/dev-login and is not safe
  // to point at production. Require an explicit opt-in for non-local targets.
  const isLocal = (u: string) => /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(u);
  if ((!isLocal(apiBase) || !isLocal(webBase)) && process.env.SMOKE_ALLOW_REMOTE !== "1") {
    console.error(
      `[smoke] refusing to run against non-local target (api=${apiBase}, web=${webBase}). ` +
        `Set SMOKE_ALLOW_REMOTE=1 to override.`,
    );
    process.exit(1);
  }

  const browser = process.argv.includes("--browser");

  // Lazy-import so the module doesn't pull DB on parse if user passes --help.
  const { runSmokeTests } = await import("../services/smoke-tests");
  const report = await runSmokeTests({ apiBase, webBase, testUserId, trigger, browser });

  console.log("");
  console.log("=== Smoke Test Report ===");
  console.log(
    `Total: ${report.totals.total} | Pass: ${report.totals.passed} | ` +
      `Fail: ${report.totals.failed} | Skip: ${report.totals.skipped} | ` +
      `${report.durationMs}ms`,
  );
  if (report.personaTotals) {
    console.log("\nPer-role breakdown:");
    for (const [persona, t] of Object.entries(report.personaTotals).sort()) {
      if (!t) continue;
      console.log(`  ${persona.padEnd(8)} ${t.passed}/${t.total} pass · ${t.failed} fail · ${t.skipped} skip`);
    }
    console.log("");
  }
  for (const c of report.checks) {
    const icon = c.status === "pass" ? "✓" : c.status === "fail" ? "✗" : "·";
    const code = c.httpCode ? `[${c.httpCode}]` : "    ";
    const persona = c.persona ? `(${c.persona.padEnd(7)})` : "         ";
    const note = c.message ? ` — ${c.message}` : "";
    console.log(`  ${icon} ${code} ${persona} ${(c.method ?? "GET").padEnd(6)} ${c.target}${note}`);
  }
  console.log(report.ok ? "\nGREEN — all checks passed" : "\nRED — failures detected");
  process.exit(report.ok ? 0 : 1);
}

main().catch((err) => {
  console.error("Smoke test runner crashed:", err);
  // Crashes count as red — strict 0 (green) / 1 (red) contract for deploy gate.
  process.exit(1);
});
