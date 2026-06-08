#!/usr/bin/env tsx
/**
 * Phase 4 demolition guards — Task #444.
 *
 * The OpenClaw + Hermes runtime cutover (Task #441) deleted the legacy
 * Telegram outbox, the in-process agent scheduler, the auto-implementer
 * pipeline, the implementation worker, and the kill switches that gated
 * them. OPENCLAW (VPS) is now the sole apex commander; Allio holds the
 * REST bridge + work-queue worker only.
 *
 * This guard ripgreps the api-server source for forbidden patterns and
 * exits non-zero if any reappear, so a future change can't silently
 * resurrect the demolished surface.
 *
 * Run: `pnpm --filter @workspace/api-server run lint:phase4-guards`
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

type Guard = {
  name: string;
  pattern: string;
  rationale: string;
};

const ROOT = resolve(import.meta.dirname, '..', 'src');

const GUARDS: Guard[] = [
  {
    name: 'no-legacy-openclaw-module',
    pattern: "from ['\"]\\./openclaw['\"]|from ['\"]\\.\\./services/openclaw['\"]|await import\\(['\"]\\./services/openclaw['\"]\\)|await import\\(['\"]\\./openclaw['\"]\\)",
    rationale: 'services/openclaw.ts was deleted in Phase 4. Use ./agent-trustee-compat for sendToTrustee, or call the bridge router.',
  },
  {
    name: 'no-trustee-alerts-module',
    pattern: "from ['\"]\\./trustee-alerts['\"]|from ['\"]\\.\\./services/trustee-alerts['\"]|await import\\(['\"]\\./trustee-alerts['\"]\\)|await import\\(['\"]\\.\\./services/trustee-alerts['\"]\\)",
    rationale: 'services/trustee-alerts.ts was deleted in Phase 4. Use notifyTrusteeAction from ./agent-trustee-compat (emits agent.health.degraded events for OPENCLAW pull).',
  },
  {
    name: 'no-agent-scheduler-module',
    pattern: "from ['\"]\\./agent-scheduler['\"]|from ['\"]\\.\\./services/agent-scheduler['\"]|startAgentScheduler|stopAgentScheduler|seedInitialTasks",
    rationale: 'services/agent-scheduler.ts was deleted in Phase 4. The work-queue worker is the only execution engine; OPENCLAW enqueues via the bridge.',
  },
  {
    name: 'no-auto-implementer-module',
    pattern: "from ['\"]\\./auto-implementer['\"]|from ['\"]\\.\\./services/auto-implementer['\"]|await import\\(['\"]\\./services/auto-implementer['\"]\\)|await import\\(['\"]\\.\\./services/auto-implementer['\"]\\)",
    rationale: 'services/auto-implementer.ts was deleted in Phase 4. OPENCLAW owns the implementation pipeline on the VPS.',
  },
  {
    name: 'no-implementation-worker-module',
    pattern: "from ['\"]\\./implementation-worker['\"]|from ['\"]\\.\\./services/implementation-worker['\"]|await import\\(['\"]\\./services/implementation-worker['\"]\\)",
    rationale: 'services/implementation-worker.ts was deleted in Phase 4. Implementation flows through OPENCLAW.',
  },
  {
    name: 'no-openclaw-heartbeat-loop',
    pattern: "openclaw-heartbeat|startOpenClawHeartbeat",
    rationale: 'services/openclaw-heartbeat.ts was deleted in Phase 4. OPENCLAW pulls events on its own cadence — Allio no longer pushes heartbeats.',
  },
  {
    name: 'no-openclaw-telegram-bot',
    pattern: "openclaw-telegram-bot|openclaw-telegram-send|openclaw-routes",
    rationale: 'openclaw-telegram-bot.ts, openclaw-telegram-send.ts, and openclaw-routes.ts were deleted in Phase 4. The only /api/openclaw/* surface is the bridge router.',
  },
  {
    name: 'no-kill-switch-env-checks',
    pattern: "SENTINEL_TELEGRAM_KILL_SWITCH|AUTO_DIVISION_WORK_DISABLED",
    rationale: 'Defensive kill switches removed in Phase 4. The legacy paths they gated no longer exist; nothing to suppress.',
  },
  {
    name: 'no-sendToOpenClaw-callers',
    pattern: "sendToOpenClaw\\(",
    rationale: 'sendToOpenClaw (legacy outbox writer) was deleted with services/openclaw.ts. Emit a Trustee event via sendToTrustee from ./agent-trustee-compat instead — OPENCLAW pulls the event_log.',
  },
];

const EXCLUDE_FILES = new Set([
  // The compat shim and these guards themselves intentionally reference
  // the deleted names in comments/strings.
  'services/agent-trustee-compat.ts',
  'scripts/phase4-guards.ts',
]);

if (!existsSync(ROOT)) {
  console.error(`[phase4-guards] src tree not found at ${ROOT}`);
  process.exit(2);
}

let totalViolations = 0;
const violations: Array<{ guard: Guard; lines: string[] }> = [];

for (const guard of GUARDS) {
  const result = spawnSync(
    'rg',
    ['-n', '--type', 'ts', '-g', '!**/__tests__/**', guard.pattern, ROOT],
    { encoding: 'utf8' },
  );
  // rg exit codes: 0 = matches, 1 = no matches, 2 = error.
  if (result.status === 2) {
    console.error(`[phase4-guards] ripgrep failed for ${guard.name}:`, result.stderr);
    process.exit(2);
  }
  const stdout = result.stdout ?? '';
  const matched = stdout
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .filter((line) => {
      // rg output format: `path:lineno:content`. Skip excluded files
      // and skip pure-comment lines so retirement notes don't trip
      // their own guards.
      const firstColon = line.indexOf(':');
      if (firstColon < 0) return true;
      const filePath = line.slice(0, firstColon);
      const rel = filePath.startsWith(ROOT)
        ? filePath.slice(ROOT.length + 1)
        : filePath;
      if (EXCLUDE_FILES.has(rel)) return false;
      const secondColon = line.indexOf(':', firstColon + 1);
      if (secondColon < 0) return true;
      const content = line.slice(secondColon + 1).trim();
      if (content.startsWith('//') || content.startsWith('*') || content.startsWith('/*')) {
        return false;
      }
      return true;
    });

  if (matched.length > 0) {
    violations.push({ guard, lines: matched });
    totalViolations += matched.length;
  }
}

if (violations.length === 0) {
  console.log('[phase4-guards] ✓ all guards clean — no Phase 4 demolition regressions.');
  process.exit(0);
}

console.error('[phase4-guards] ✗ Phase 4 demolition regressions detected:');
for (const { guard, lines } of violations) {
  console.error(`\n  Guard: ${guard.name}`);
  console.error(`  Why:   ${guard.rationale}`);
  for (const line of lines) console.error(`    ${line}`);
}
console.error(`\nTotal violations: ${totalViolations}`);
process.exit(1);
