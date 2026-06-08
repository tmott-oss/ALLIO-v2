import { db } from '../db';
import { agentCircuitBreaker, agentCircuitBreakerEvents } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';
import { sendToTrustee } from './agent-trustee-compat';

const FAILURE_THRESHOLD = 3;
const COOLDOWN_MINUTES = 60;

// Configurable healthy-window: number of consecutive successful probes the
// breaker must observe in `half_open` before fully closing. Defaults to 2 so
// a single lucky probe can't paper over a still-flaky upstream. Set
// PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD=1 to restore the original
// fail-fast-recover-fast behavior. (Task #218.)
const HEALTHY_RECOVERY_SUCCESSES = (() => {
  const raw = parseInt(process.env.PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD || '', 10);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return 2;
})();

/**
 * Canonical Playwright agent IDs used for circuit-breaker state. Real agent
 * tasks dispatch under different IDs (e.g. `CANVA`, `PIXEL`, `PEXEL` route to
 * the Canva browser path; `DR-TRIAGE` routes to the Rupa Health path when the
 * task is a lab order). This mapping unifies both sides so scheduler pause
 * checks AND circuit recording look at the same row.
 */
export const PLAYWRIGHT_CANONICAL = {
  RUPA: 'RUPA_HEALTH_AGENT',
  // CANVA_AGENT removed — PIXEL no longer uses Playwright/Canva. Kept the
  // key absent so resolvePlaywrightAgentKey returns null for PIXEL/PEXEL
  // and dispatch flows go through the standard image-generation path.
  PRESENTATION_PDF: 'PRESENTATION_PDF',
} as const;

export type PlaywrightAgentKey = typeof PLAYWRIGHT_CANONICAL[keyof typeof PLAYWRIGHT_CANONICAL];

/**
 * Resolve a task agentId (+ optional title hint for the DR-TRIAGE lab-order
 * branch) into the canonical Playwright circuit ID, or null if the task is
 * not Playwright-driven.
 */
export function resolvePlaywrightAgentKey(
  agentId: string | null | undefined,
  titleOrDesc?: string,
): PlaywrightAgentKey | null {
  const id = (agentId || '').toUpperCase();
  // PIXEL/PEXEL/CANVA used to route through CANVA_AGENT (Playwright). After
  // the Canva removal those agents no longer have a Playwright circuit —
  // they route through pixel-image-agent / huggingface-media instead.
  if (id === 'RUPA' || id === 'RUPA_HEALTH_AGENT') {
    return PLAYWRIGHT_CANONICAL.RUPA;
  }
  if (id === 'PRESENTATION_PDF') {
    return PLAYWRIGHT_CANONICAL.PRESENTATION_PDF;
  }
  // DR-TRIAGE only goes through Rupa for lab-order tasks
  if (id === 'DR-TRIAGE' && /\b(lab|test|panel|blood\s?work|order|rupa|specimen|draw|diagnostic)\b/i.test(titleOrDesc || '')) {
    return PLAYWRIGHT_CANONICAL.RUPA;
  }
  // Title-based heuristic fallback
  if (/\b(presentation\s*pdf|export\s*pdf)\b/i.test(titleOrDesc || '')) {
    return PLAYWRIGHT_CANONICAL.PRESENTATION_PDF;
  }
  if (/\brupa\b/i.test(titleOrDesc || '')) {
    return PLAYWRIGHT_CANONICAL.RUPA;
  }
  return null;
}

/**
 * Underlying breaker state machine value (mutually exclusive). Snooze is
 * tracked separately because it suppresses Trustee/email alerts only —
 * execution still follows the open/half_open/closed gate.
 */
export type CircuitMachineState = 'closed' | 'open' | 'half_open';

/**
 * Reported state surfaced to operators. `snoozed` is a derived overlay:
 * the breaker is in some underlying machine state AND snoozedUntil > now.
 * UI shows a distinct SNOOZED badge so operators see at a glance that
 * alerting is currently suppressed for this agent.
 */
export type CircuitReportedState = CircuitMachineState | 'snoozed';

export interface CircuitState {
  open: boolean;
  pausedUntil?: Date;
  consecutiveFailures: number;
  reason?: string;
  /** Reported state including the `snoozed` overlay — surfaced for the Automation Health UI. */
  state?: CircuitReportedState;
  /** Underlying machine state (never `snoozed`). */
  machineState?: CircuitMachineState;
  /** Successful probes accumulated while half_open (toward recovery threshold). */
  halfOpenSuccesses?: number;
  /** Threshold of successful probes required to fully close from half_open. */
  recoveryThreshold?: number;
  /** Last error captured when the breaker tripped closed -> open. */
  lastTripReason?: string | null;
  /** When the most recent failure was recorded. */
  lastFailureAt?: Date | null;
  /** Active alert snooze (suppresses Trustee/email pages). Null when no snooze is active. */
  snoozedUntil?: Date | null;
  snoozedAt?: Date | null;
  snoozedBy?: string | null;
  snoozeReason?: string | null;
}

function deriveSnoozeFields(row: {
  snoozedUntil?: Date | null;
  snoozedAt?: Date | null;
  snoozedBy?: string | null;
  snoozeReason?: string | null;
} | undefined, now: Date) {
  const until = row?.snoozedUntil instanceof Date ? row.snoozedUntil : null;
  const active = !!(until && until > now);
  return {
    snoozeActive: active,
    snoozedUntil: active ? until : null,
    snoozedAt: active ? row?.snoozedAt ?? null : null,
    snoozedBy: active ? row?.snoozedBy ?? null : null,
    snoozeReason: active ? row?.snoozeReason ?? null : null,
  };
}

/**
 * Returns whether the circuit for `agentId` is currently OPEN (i.e. should
 * skip Playwright runs) or CLOSED. After 3 consecutive failures, the
 * circuit opens for COOLDOWN_MINUTES; new attempts during that window
 * short-circuit immediately.
 */
export async function checkPlaywrightCircuit(agentId: string): Promise<CircuitState> {
  const rows = await db
    .select()
    .from(agentCircuitBreaker)
    .where(eq(agentCircuitBreaker.agentId, agentId))
    .limit(1);

  const now = new Date();

  if (rows.length === 0) {
    return {
      open: false,
      consecutiveFailures: 0,
      state: 'closed',
      machineState: 'closed',
      halfOpenSuccesses: 0,
      recoveryThreshold: HEALTHY_RECOVERY_SUCCESSES,
      lastTripReason: null,
      lastFailureAt: null,
      snoozedUntil: null,
      snoozedAt: null,
      snoozedBy: null,
      snoozeReason: null,
    };
  }

  const row = rows[0];
  const snooze = deriveSnoozeFields(row, now);

  // Resolve the underlying machine state, performing the open -> half_open
  // auto-transition on read once the cooldown has elapsed.
  let machineState: CircuitMachineState =
    (row.state as CircuitMachineState | undefined) ?? 'closed';
  let halfOpenSuccesses = row.halfOpenSuccesses ?? 0;

  if (machineState === 'open' && row.pausedUntil && row.pausedUntil <= now) {
    await db
      .update(agentCircuitBreaker)
      .set({ state: 'half_open', halfOpenSuccesses: 0, updatedAt: now })
      .where(eq(agentCircuitBreaker.agentId, agentId));
    console.info(
      `[CIRCUIT-BREAKER] ${agentId} cooldown elapsed — transitioning open -> half_open (need ${HEALTHY_RECOVERY_SUCCESSES} healthy probes to close)`,
    );
    machineState = 'half_open';
    halfOpenSuccesses = 0;
  }

  // Reported state overlays `snoozed` on top of the machine state so the UI
  // can show a distinct badge whenever alerting is suppressed, regardless of
  // whether the underlying breaker is open/half_open/closed.
  const reportedState: CircuitReportedState = snooze.snoozeActive ? 'snoozed' : machineState;

  const stillOpenWithCooldown =
    machineState === 'open' && row.pausedUntil && row.pausedUntil > now;

  const baseReason = stillOpenWithCooldown
    ? row.lastTripReason ||
      `Circuit open until ${row.pausedUntil!.toISOString()} after ${row.consecutiveFailures} consecutive failures`
    : undefined;

  return {
    open: !!stillOpenWithCooldown,
    pausedUntil: stillOpenWithCooldown ? row.pausedUntil ?? undefined : undefined,
    consecutiveFailures: row.consecutiveFailures,
    reason: baseReason,
    state: reportedState,
    machineState,
    halfOpenSuccesses,
    recoveryThreshold: HEALTHY_RECOVERY_SUCCESSES,
    lastTripReason: row.lastTripReason ?? null,
    lastFailureAt: row.lastFailureAt ?? null,
    snoozedUntil: snooze.snoozedUntil,
    snoozedAt: snooze.snoozedAt,
    snoozedBy: snooze.snoozedBy,
    snoozeReason: snooze.snoozeReason,
  };
}

export async function recordPlaywrightSuccess(agentId: string): Promise<void> {
  const now = new Date();

  const rows = await db
    .select()
    .from(agentCircuitBreaker)
    .where(eq(agentCircuitBreaker.agentId, agentId))
    .limit(1);

  const previousState = rows[0]?.state ?? 'closed';
  const pausedAt = rows[0]?.pausedAt ?? null;
  const priorHalfOpenSuccesses = rows[0]?.halfOpenSuccesses ?? 0;

  // Auto-recovery: if we're in half_open we require HEALTHY_RECOVERY_SUCCESSES
  // consecutive successful probes before fully closing. A success in
  // half_open below the threshold keeps the breaker half_open and just
  // bumps the counter — it does NOT clear pausedAt/pausedUntil yet, so a
  // subsequent failure (handled in recordPlaywrightFailure) re-opens with
  // the original downtime preserved for the recovery alert.
  const newHalfOpenSuccesses = previousState === 'half_open' ? priorHalfOpenSuccesses + 1 : 0;
  const remainsHalfOpen =
    previousState === 'half_open' && newHalfOpenSuccesses < HEALTHY_RECOVERY_SUCCESSES;
  const transitionedToClosed =
    !remainsHalfOpen && (previousState === 'open' || previousState === 'half_open');

  if (remainsHalfOpen) {
    // Probe-only update: bump counter, keep state=half_open, preserve
    // pausedAt/pausedUntil/lastTripReason so we don't lose audit context.
    await db
      .insert(agentCircuitBreaker)
      .values({
        agentId,
        consecutiveFailures: 0,
        state: 'half_open',
        halfOpenSuccesses: newHalfOpenSuccesses,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: agentCircuitBreaker.agentId,
        set: {
          consecutiveFailures: 0,
          state: 'half_open',
          halfOpenSuccesses: newHalfOpenSuccesses,
          updatedAt: now,
        },
      });
    console.info(
      `[CIRCUIT-BREAKER] ${agentId} half_open recovery probe ${newHalfOpenSuccesses}/${HEALTHY_RECOVERY_SUCCESSES} succeeded`,
    );
    return;
  }

  await db
    .insert(agentCircuitBreaker)
    .values({
      agentId,
      consecutiveFailures: 0,
      state: 'closed',
      halfOpenSuccesses: 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: agentCircuitBreaker.agentId,
      set: {
        consecutiveFailures: 0,
        state: 'closed',
        pausedAt: null,
        pausedUntil: null,
        halfOpenSuccesses: 0,
        lastTripReason: null,
        updatedAt: now,
      },
    });

  if (transitionedToClosed) {
    const downtimeMs = pausedAt ? now.getTime() - pausedAt.getTime() : 0;
    const downtimeLabel = formatDowntime(downtimeMs);

    console.info(
      `[CIRCUIT-BREAKER] ${agentId} circuit RECOVERED (closed) after downtime of ${downtimeLabel}`,
    );

    await db
      .insert(agentCircuitBreakerEvents)
      .values({
        agentId,
        transition: 'recover',
        alertSuppressed: false,
        consecutiveFailures: 0,
        reason: `Recovered after downtime of ${downtimeLabel}`,
        createdAt: now,
      })
      .catch((err) => {
        console.error(`[CIRCUIT-BREAKER] Failed to record recover event for ${agentId}:`, err);
      });

    const alertMessage =
      `✅ Automation agent BACK ONLINE: ${agentId}\n` +
      `Previous state: ${previousState}\n` +
      `Downtime: ${downtimeLabel}` +
      (pausedAt ? `\nOffline since: ${pausedAt.toISOString()}` : '') +
      `\nRecovered at: ${now.toISOString()}`;

    sendToTrustee('PLAYWRIGHT-CIRCUIT-BREAKER', alertMessage, 'normal').catch((err) => {
      console.error(`[CIRCUIT-BREAKER] Failed to send Trustee recovery alert for ${agentId}:`, err);
    });

    // Clear the open-alert dedupe row so the next genuine outage emits a
    // fresh page even if it falls inside the previous cooldown window.
    try {
      const { markCircuitBreakerRecovered } = await import('./playwright-health-alerts');
      await markCircuitBreakerRecovered(agentId);
    } catch (err: any) {
      console.error(`[CIRCUIT-BREAKER] Failed to clear open-alert dedupe for ${agentId}:`, err?.message ?? err);
    }
  }
}

function formatDowntime(ms: number): string {
  if (ms <= 0) return 'unknown';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (hours === 0) parts.push(`${seconds}s`);
  return parts.join(' ');
}

export async function recordPlaywrightFailure(agentId: string, errorMsg: string): Promise<CircuitState> {
  const now = new Date();
  const cooldownEnd = new Date(now.getTime() + COOLDOWN_MINUTES * 60 * 1000);

  // Read current count
  const rows = await db
    .select()
    .from(agentCircuitBreaker)
    .where(eq(agentCircuitBreaker.agentId, agentId))
    .limit(1);

  const currentFails = rows[0]?.consecutiveFailures ?? 0;
  const previousState = rows[0]?.state ?? 'closed';
  const newFails = currentFails + 1;
  const shouldOpen = newFails >= FAILURE_THRESHOLD;

  // A failure during half_open immediately re-opens the breaker (regardless
  // of consecutiveFailures threshold) — half_open is a probe state and any
  // failure means upstream is still unhealthy. Reset the recovery counter so
  // the next cooldown starts fresh.
  const reopenFromHalfOpen = previousState === 'half_open';
  const opening = shouldOpen || reopenFromHalfOpen;
  const transitionedToOpen = opening && previousState !== 'open';
  const truncatedReason = errorMsg ? errorMsg.slice(0, 500) : null;

  await db
    .insert(agentCircuitBreaker)
    .values({
      agentId,
      consecutiveFailures: newFails,
      state: opening ? 'open' : 'closed',
      lastFailureAt: now,
      pausedAt: opening ? now : null,
      pausedUntil: opening ? cooldownEnd : null,
      halfOpenSuccesses: 0,
      lastTripReason: opening ? truncatedReason : null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: agentCircuitBreaker.agentId,
      set: {
        consecutiveFailures: sql`${agentCircuitBreaker.consecutiveFailures} + 1`,
        state: opening ? 'open' : sql`${agentCircuitBreaker.state}`,
        lastFailureAt: now,
        pausedAt: opening ? now : sql`${agentCircuitBreaker.pausedAt}`,
        pausedUntil: opening ? cooldownEnd : sql`${agentCircuitBreaker.pausedUntil}`,
        halfOpenSuccesses: opening ? 0 : sql`${agentCircuitBreaker.halfOpenSuccesses}`,
        lastTripReason: opening
          ? (truncatedReason ?? sql`${agentCircuitBreaker.lastTripReason}`)
          : sql`${agentCircuitBreaker.lastTripReason}`,
        updatedAt: now,
      },
    });

  if (opening) {
    const cause = reopenFromHalfOpen && !shouldOpen
      ? `failed recovery probe in half_open`
      : `${newFails} failures`;
    console.warn(
      `[CIRCUIT-BREAKER] ${agentId} circuit OPEN after ${cause}. Cooldown until ${cooldownEnd.toISOString()}. Last error: ${errorMsg}`,
    );
  }

  if (transitionedToOpen) {
    const snoozedUntil = rows[0]?.snoozedUntil ?? null;
    const isSnoozed = snoozedUntil instanceof Date && snoozedUntil > now;

    await db
      .insert(agentCircuitBreakerEvents)
      .values({
        agentId,
        transition: 'open',
        alertSuppressed: isSnoozed,
        consecutiveFailures: newFails,
        reason: errorMsg ? errorMsg.slice(0, 500) : null,
        createdAt: now,
      })
      .catch((err) => {
        console.error(`[CIRCUIT-BREAKER] Failed to record open event for ${agentId}:`, err);
      });

    if (isSnoozed) {
      console.warn(
        `[CIRCUIT-BREAKER] Trustee/SENTINEL alerts SUPPRESSED for ${agentId} — snoozed until ${snoozedUntil!.toISOString()} ` +
          `(by ${rows[0]?.snoozedBy ?? 'unknown'}). Open transition still recorded.`,
      );
    } else {
      // Defer require to break the circular import (alerts -> circuit-breaker for resolvePlaywrightAgentKey).
      import('./playwright-health-alerts')
        .then((m) => m.alertCircuitBreakerOpened(agentId, newFails, cooldownEnd, errorMsg))
        .catch((err) => {
          console.error(`[CIRCUIT-BREAKER] Failed to dispatch health alert for ${agentId}:`, err);
        });
    }
  }

  const snooze = deriveSnoozeFields(rows[0], now);
  const machineState: CircuitMachineState = opening
    ? 'open'
    : ((previousState as CircuitMachineState | undefined) ?? 'closed');
  const reportedState: CircuitReportedState = snooze.snoozeActive ? 'snoozed' : machineState;

  return {
    open: opening,
    pausedUntil: opening ? cooldownEnd : undefined,
    consecutiveFailures: newFails,
    reason: opening
      ? truncatedReason ?? `Auto-paused after ${newFails} failures`
      : undefined,
    state: reportedState,
    machineState,
    halfOpenSuccesses: opening ? 0 : (rows[0]?.halfOpenSuccesses ?? 0),
    recoveryThreshold: HEALTHY_RECOVERY_SUCCESSES,
    lastTripReason: opening ? truncatedReason : (rows[0]?.lastTripReason ?? null),
    lastFailureAt: now,
    snoozedUntil: snooze.snoozedUntil,
    snoozedAt: snooze.snoozedAt,
    snoozedBy: snooze.snoozedBy,
    snoozeReason: snooze.snoozeReason,
  };
}
