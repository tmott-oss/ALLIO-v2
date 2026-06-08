import { db } from '../db';
import { agentTasks, sentinelNotifications } from '@shared/schema';
import { and, eq, lt } from 'drizzle-orm';
import { sendToTrustee } from './agent-trustee-compat';
import { resolvePlaywrightAgentKey } from './playwright-circuit-breaker';
import { log } from '../index';
import { shouldSendAlert, markAlertResolved } from './sentinel-alert-dedupe';

const BACKLOG_STUCK_MINUTES = 15;
const BACKLOG_THRESHOLD = 3;
// Cooldowns chosen per alert type:
//   * pw_backlog       30 min — fast-moving operational signal, want re-pages soon
//   * pw_circuit_open  60 min — circuit cooldown is long, no point re-paging sooner
//   * stale_lock_sweep  6 h   — only fires at boot, dedupe across crash-loops
const BACKLOG_COOLDOWN_SEC = 30 * 60;
const CIRCUIT_OPEN_COOLDOWN_SEC = 60 * 60;
const STALE_LOCK_COOLDOWN_SEC = 6 * 60 * 60;

let backlogConditionActive = false;

async function writeSentinelAlert(
  title: string,
  message: string,
  priority: 1 | 2 | 3,
  agentId: string,
): Promise<void> {
  try {
    await db.insert(sentinelNotifications).values({
      type: 'system_alert',
      title,
      message,
      agentId,
      division: 'engineering',
      priority,
    });
  } catch (err: any) {
    log(`[PW-ALERT] Failed to write SENTINEL alert "${title}": ${err?.message ?? err}`, 'playwright-health-alerts');
  }
}

async function pushTrustee(
  fromAgent: string,
  message: string,
  priority: 'urgent' | 'high' | 'normal' | 'low',
): Promise<void> {
  try {
    await sendToTrustee(fromAgent, message, priority);
  } catch (err: any) {
    log(`[PW-ALERT] Failed to push Trustee message from ${fromAgent}: ${err?.message ?? err}`, 'playwright-health-alerts');
  }
}

/**
 * Fired by the Playwright circuit breaker the moment it transitions
 * closed/half_open → open. Pushes both an OpenClaw Trustee message AND a
 * SENTINEL system_alert so operators don't have to be staring at the
 * dashboard tab.
 */
export async function alertCircuitBreakerOpened(
  agentId: string,
  consecutiveFailures: number,
  cooldownEnd: Date,
  lastError: string,
): Promise<void> {
  const trusteeMsg =
    `🚨 Automation agent OFFLINE: ${agentId}\n` +
    `Failure count: ${consecutiveFailures} consecutive failures\n` +
    `Cooldown until: ${cooldownEnd.toISOString()}\n` +
    `Last error: ${lastError}`;

  const sentinelMsg =
    `Playwright circuit breaker OPEN for ${agentId} after ${consecutiveFailures} consecutive failures. ` +
    `Paused until ${cooldownEnd.toISOString()}. Last error: ${lastError}`;

  // Dedupe: a circuit OPEN for one agent should produce exactly one Trustee
  // page until the breaker recovers (markCircuitBreakerResolved) or the
  // 60-minute cooldown elapses. Fingerprint includes the failure count so a
  // re-trip after recovery (e.g. 5 -> 10 fails) is treated as a new incident.
  const decision = await shouldSendAlert({
    alertType: 'pw_circuit_open',
    entity: agentId,
    severity: 'high',
    cooldownSeconds: CIRCUIT_OPEN_COOLDOWN_SEC,
    fingerprintInput: `pw_circuit_open|${agentId}|${consecutiveFailures}`,
  });
  if (!decision.send) {
    log(`[PW-ALERT] Suppressed duplicate circuit-OPEN page for ${agentId} (${decision.reason}, suppressed=${decision.suppressedCount})`, 'playwright-health-alerts');
    // Still write the SENTINEL inbox row so the dashboard reflects state,
    // but skip the Trustee Telegram push.
    await writeSentinelAlert(`Playwright circuit OPEN: ${agentId}`, sentinelMsg, 1, agentId);
    return;
  }

  await Promise.all([
    pushTrustee('PLAYWRIGHT-CIRCUIT-BREAKER', trusteeMsg, 'high'),
    writeSentinelAlert(`Playwright circuit OPEN: ${agentId}`, sentinelMsg, 1, agentId),
  ]);
}

/**
 * Called by the Playwright circuit breaker when an agent transitions back to
 * `closed` so the next genuine outage emits a fresh page even if it falls
 * inside the cooldown window of the previous open alert.
 */
export async function markCircuitBreakerRecovered(agentId: string): Promise<void> {
  await markAlertResolved({
    alertType: 'pw_circuit_open',
    entity: agentId,
    severity: 'high',
  });
}

/**
 * Fired on boot when sweepDeadInstanceLocks deletes >0 stale rows.
 * Indicates the previous server instance(s) crashed without releasing locks.
 */
export async function alertStaleLockSweep(rowsDeleted: number): Promise<void> {
  if (rowsDeleted <= 0) return;

  const trusteeMsg =
    `🧹 Boot lock sweep recovered ${rowsDeleted} stale agent lock${rowsDeleted === 1 ? '' : 's'}. ` +
    `A previous server instance likely crashed without releasing them. ` +
    `Automation agents have been unblocked.`;

  const sentinelMsg =
    `sweepDeadInstanceLocks deleted ${rowsDeleted} stale row${rowsDeleted === 1 ? '' : 's'} on boot ` +
    `(PID-reuse / heartbeat-stale / dead-PID liveness). Locks have been released and automation should resume.`;

  // Dedupe: a crash-loop that fires the boot sweep every few seconds should
  // page the Trustee at most once per 6h. Fingerprint includes rowsDeleted so
  // a materially different sweep size is treated as a new incident.
  const decision = await shouldSendAlert({
    alertType: 'stale_lock_sweep',
    entity: 'global',
    severity: 'normal',
    cooldownSeconds: STALE_LOCK_COOLDOWN_SEC,
    fingerprintInput: `stale_lock_sweep|${rowsDeleted}`,
  });
  if (!decision.send) {
    log(`[PW-ALERT] Suppressed duplicate stale-lock-sweep page (${decision.reason}, suppressed=${decision.suppressedCount})`, 'playwright-health-alerts');
    await writeSentinelAlert(
      `Stale agent locks recovered (${rowsDeleted})`,
      sentinelMsg,
      2,
      'AGENT-LOCK-SWEEPER',
    );
    return;
  }

  await Promise.all([
    pushTrustee('AGENT-LOCK-SWEEPER', trusteeMsg, 'normal'),
    writeSentinelAlert(
      `Stale agent locks recovered (${rowsDeleted})`,
      sentinelMsg,
      2,
      'AGENT-LOCK-SWEEPER',
    ),
  ]);
}

interface BacklogReport {
  stuckCount: number;
  oldestStuckMinutes: number;
  perAgent: Map<string, number>;
}

async function computePlaywrightBacklog(): Promise<BacklogReport> {
  const cutoff = new Date(Date.now() - BACKLOG_STUCK_MINUTES * 60 * 1000);
  // agent_tasks has no startedAt column in the schema; updatedAt is bumped
  // when the row transitions to in_progress, so it's a faithful proxy for
  // "in_progress for >X min".
  const rows = await db
    .select({
      agentId: agentTasks.agentId,
      title: agentTasks.title,
      description: agentTasks.description,
      startedAt: agentTasks.updatedAt,
    })
    .from(agentTasks)
    .where(and(eq(agentTasks.status, 'in_progress'), lt(agentTasks.updatedAt, cutoff)));

  const perAgent = new Map<string, number>();
  let oldestMs = 0;
  let stuckCount = 0;
  const now = Date.now();

  for (const row of rows) {
    const titleHint = `${row.title ?? ''} ${row.description ?? ''}`;
    const key = resolvePlaywrightAgentKey(row.agentId, titleHint);
    if (!key) continue;
    stuckCount++;
    perAgent.set(key, (perAgent.get(key) ?? 0) + 1);
    if (row.startedAt) {
      const age = now - new Date(row.startedAt).getTime();
      if (age > oldestMs) oldestMs = age;
    }
  }

  return {
    stuckCount,
    oldestStuckMinutes: Math.floor(oldestMs / 60000),
    perAgent,
  };
}

/**
 * Periodic check (called from the scheduler every minute) — alerts when
 * Playwright-driven tasks pile up. Threshold: >3 stuck tasks in_progress
 * for >15 minutes. Re-alerts at most once per 30 minutes while the
 * condition persists; auto-resets when the backlog clears.
 */
export async function runPlaywrightBacklogCheck(): Promise<void> {
  let report: BacklogReport;
  try {
    report = await computePlaywrightBacklog();
  } catch (err: any) {
    log(`[PW-ALERT] Backlog check failed: ${err?.message ?? err}`, 'playwright-health-alerts');
    return;
  }

  const overThreshold = report.stuckCount > BACKLOG_THRESHOLD;

  if (!overThreshold) {
    if (backlogConditionActive) {
      backlogConditionActive = false;
      log('[PW-ALERT] Playwright backlog cleared', 'playwright-health-alerts');
    }
    // Always mark resolved when the backlog is below threshold — relying
    // only on the in-memory `backlogConditionActive` flag would miss the
    // case where the process restarted while a backlog was active and the
    // flag came back as false. markAlertResolved is idempotent (no-op if
    // the row is already resolved or doesn't exist), so the steady-state
    // cost is one cheap UPDATE per check.
    await markAlertResolved({
      alertType: 'pw_backlog',
      entity: 'global',
      severity: 'high',
    });
    return;
  }

  backlogConditionActive = true;

  // Sort by agent key so the breakdown string is deterministic across
  // runs — Map insertion order depends on DB row order from
  // computePlaywrightBacklog() (no ORDER BY), which would otherwise cause
  // the dedupe fingerprint to flap and re-fire alerts for an unchanged
  // backlog.
  const breakdown = Array.from(report.perAgent.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([agent, n]) => `${agent}: ${n}`)
    .join(', ');

  const trusteeMsg =
    `⚠️ Playwright backlog: ${report.stuckCount} task${report.stuckCount === 1 ? '' : 's'} stuck >${BACKLOG_STUCK_MINUTES} min ` +
    `(oldest ${report.oldestStuckMinutes} min). Breakdown — ${breakdown}. ` +
    `Check the automation dashboard.`;

  const sentinelMsg =
    `${report.stuckCount} Playwright-driven task(s) have been in_progress for over ${BACKLOG_STUCK_MINUTES} minutes ` +
    `(oldest ${report.oldestStuckMinutes} min). Per-agent: ${breakdown}.`;

  // Cross-process dedupe via the shared SENTINEL alert table. Fingerprint
  // is the per-agent breakdown — a meaningfully different stuck mix is
  // treated as a new incident even within the cooldown window.
  const decision = await shouldSendAlert({
    alertType: 'pw_backlog',
    entity: 'global',
    severity: 'high',
    cooldownSeconds: BACKLOG_COOLDOWN_SEC,
    fingerprintInput: `pw_backlog|${breakdown}`,
  });
  if (!decision.send) {
    log(`[PW-ALERT] Suppressed duplicate Playwright-backlog page (${decision.reason}, suppressed=${decision.suppressedCount})`, 'playwright-health-alerts');
    return;
  }

  await Promise.all([
    pushTrustee('PLAYWRIGHT-BACKLOG-MONITOR', trusteeMsg, 'high'),
    writeSentinelAlert(
      `Playwright backlog: ${report.stuckCount} stuck >${BACKLOG_STUCK_MINUTES}m`,
      sentinelMsg,
      1,
      'PLAYWRIGHT-BACKLOG-MONITOR',
    ),
  ]);
}

/** Test-only — reset internal dedupe state. */
export function __resetBacklogAlertStateForTests(): void {
  backlogConditionActive = false;
}
