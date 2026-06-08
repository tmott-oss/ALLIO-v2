/**
 * Task #343 — Notify the Trustee the moment an agent goes offline.
 *
 * The /api/sentinel/agents/health route lets a Trustee see live vs.
 * offline agents, but until now they had to be staring at the dashboard
 * to notice a credential failure or model outage. This watcher closes
 * the loop:
 *
 *   - Periodically re-runs the same provider + per-agent self-tests
 *     the dashboard renders.
 *   - On any agent that flips live -> offline, it fires a Trustee alert
 *     (Telegram primary, WhatsApp fallback, dashboard fan-out) via
 *     `notifyTrusteeAction`, which itself sits on `sentinel-alert-dedupe`
 *     so a flapping probe can't spam the inbox.
 *   - When an agent comes back online, the dedupe row is resolved so
 *     the next genuine outage pages immediately rather than waiting out
 *     the cooldown.
 *   - Sustained outages (still offline after SUSTAINED_OUTAGE_MIN) are
 *     escalated once at `urgent` severity, which fires both Telegram
 *     and WhatsApp in parallel inside `notifyTrusteeAction`.
 *
 * Statically-offline agents (DR-FORMULA, etc.) are excluded — they're
 * expected dormant and would otherwise page the Trustee on every tick.
 */

import { log } from '../index';
import { runProviderProbes, runAgentSelfTests, type AgentProbeResult } from './agent-self-test';
import {
  AGENT_MODEL_ASSIGNMENTS,
  STATIC_OFFLINE_AGENTS,
} from './sentinel-orchestrator';
import { notifyTrusteeAction } from './agent-trustee-compat';
import { markAlertResolved } from './sentinel-alert-dedupe';

type AgentLiveStatus = 'live' | 'offline';

interface AgentWatchState {
  status: AgentLiveStatus;
  /** When the current status was first observed (ms epoch). */
  since: number;
  /** Last reason captured when offline (used in alert body + fingerprint). */
  reason: string;
  /** True once we've already sent the urgent escalation for this outage. */
  escalated: boolean;
  /** Last time we paged Trustee about this agent (ms epoch). 0 = never. */
  lastPagedAt: number;
}

const state = new Map<string, AgentWatchState>();
let hydrated = false;
let lastRunAt = 0;

/** Minimum gap between watcher passes — caller (scheduler) ticks every minute. */
const MIN_RUN_INTERVAL_MS = 5 * 60 * 1000;

/** How long an agent must stay offline before urgent (Telegram + WhatsApp) escalation. */
const SUSTAINED_OUTAGE_MS = 30 * 60 * 1000;

/** Cooldown for the initial live -> offline alert. Matches Trustee default. */
const FIRST_FIRE_COOLDOWN_SEC = 30 * 60;

/** Cooldown for the sustained-outage urgent re-page. */
const SUSTAINED_COOLDOWN_SEC = 6 * 60 * 60;

/**
 * Per-agent hard floor between consecutive Trustee pages, regardless of
 * recovery state. Without this a flapping agent that bounces live ⇄ offline
 * every probe pass blows past the dedupe (because we resolve on recovery)
 * and pages every 5 min. Verified 2026-05-21: ALLIO-SUPPORT flapped and
 * generated 30+ Telegram pages inside 10 minutes. Floor is intentionally
 * long — operators do NOT need a fresh page every 4h when something is
 * already known-bad; the dashboard + sustained-outage urgent escalation
 * handle ongoing visibility.
 */
const MIN_PAGE_INTERVAL_MS = 4 * 60 * 60 * 1000;

function classify(
  agentId: string,
  agentProbe: AgentProbeResult | undefined,
  providerProbe: { status: string; usable: boolean; reason: string } | undefined,
): { status: AgentLiveStatus | 'static_offline'; reason: string } {
  if (STATIC_OFFLINE_AGENTS[agentId]) {
    return { status: 'static_offline', reason: STATIC_OFFLINE_AGENTS[agentId] };
  }
  if (agentProbe) {
    if (agentProbe.status === 'live') return { status: 'live', reason: agentProbe.reason };
    if (agentProbe.status === 'static_offline') {
      return { status: 'static_offline', reason: agentProbe.reason };
    }
    return { status: 'offline', reason: `agent self-test ${agentProbe.status}: ${agentProbe.reason}` };
  }
  if (!providerProbe) return { status: 'live', reason: 'no provider probe available (treated as inconclusive)' };
  if (!providerProbe.usable) {
    // KILL THE CASCADE. The old code marked every agent on a provider as
    // offline the moment the provider-level whoami probe failed. On 2026-05-20
    // a single slow Gemini whoami flipped 22 agents (DIANE, ENTHEOS, MICROBIA,
    // MUSE, ...) to offline simultaneously and fired 22 [HIGH] pages. Provider
    // whoami failure ≠ every agent on that provider is down. Without an
    // explicit per-agent probe failure, treat as inconclusive (degraded-live).
    // Real agent outages still surface when the per-agent probe runs and
    // returns 'offline' (e.g. 4xx/5xx/empty response from generateContent).
    return { status: 'live', reason: `provider degraded (${providerProbe.status}: ${providerProbe.reason}) — per-agent probe inconclusive, NOT flipping offline` };
  }
  return { status: 'live', reason: providerProbe.reason };
}

/**
 * Seed in-memory state from agent_registry.isActive on first run so a
 * boot that finds an agent already offline doesn't fire a "just went
 * offline" alert (the boot path already broadcast that). We only emit
 * Trustee pages on observed live -> offline TRANSITIONS after hydration.
 */
async function hydrateFromRegistry(): Promise<void> {
  try {
    const { db } = await import('../db');
    const { agentRegistry } = await import('@shared/schema');
    const rows = await db.select({ agentId: agentRegistry.agentId, isActive: agentRegistry.isActive }).from(agentRegistry);
    const now = Date.now();
    for (const r of rows) {
      const id = String(r.agentId);
      if (!AGENT_MODEL_ASSIGNMENTS[id] && !AGENT_MODEL_ASSIGNMENTS[id.toUpperCase()]) continue;
      const key = AGENT_MODEL_ASSIGNMENTS[id] ? id : id.toUpperCase();
      if (STATIC_OFFLINE_AGENTS[key]) continue;
      state.set(key, {
        status: r.isActive ? 'live' : 'offline',
        since: now,
        reason: r.isActive ? 'hydrated:active' : 'hydrated:inactive',
        escalated: false,
        lastPagedAt: 0,
      });
    }
  } catch (err: any) {
    log(`[OFFLINE-WATCH] Registry hydration failed (continuing with empty state): ${err?.message ?? err}`, 'agent-offline-alerts');
  }
}

async function fireOfflineAlert(
  agentId: string,
  provider: string,
  model: string,
  reason: string,
): Promise<void> {
  const title = `Agent OFFLINE: ${agentId}`;
  const message =
    `Health watcher detected ${agentId} (${provider}/${model}) flipped live -> offline.\n` +
    `Reason: ${reason}\n\n` +
    `This is the first transition page. If the outage persists for ${Math.round(SUSTAINED_OUTAGE_MS / 60000)} minutes, ` +
    `an urgent escalation will follow on Telegram + WhatsApp.`;

  try {
    const result = await notifyTrusteeAction({
      alertType: 'agent_offline',
      title,
      message,
      severity: 'high',
      fromAgent: 'SENTINEL',
      entity: agentId,
      cooldownSeconds: FIRST_FIRE_COOLDOWN_SEC,
      fingerprintInput: `agent_offline|${agentId}|${reason}`,
      metadata: { agentId, provider, model, reason, transition: 'live_to_offline' },
    });
    log(
      `[OFFLINE-WATCH] ${agentId} live->offline page: telegram=${result.telegram.ok} whatsapp=${result.whatsapp.ok} dedupe=${result.dedupe.reason}`,
      'agent-offline-alerts',
    );
  } catch (err: any) {
    log(`[OFFLINE-WATCH] notifyTrusteeAction failed for ${agentId}: ${err?.message ?? err}`, 'agent-offline-alerts');
  }
}

async function fireSustainedOutageAlert(
  agentId: string,
  provider: string,
  model: string,
  reason: string,
  outageMs: number,
): Promise<void> {
  const minutes = Math.round(outageMs / 60000);
  const title = `Agent STILL OFFLINE: ${agentId} (${minutes}m)`;
  const message =
    `${agentId} (${provider}/${model}) has been offline for ${minutes} minutes.\n` +
    `Reason: ${reason}\n\n` +
    `Escalating to urgent — this page is being delivered on both Telegram and WhatsApp.`;

  try {
    const result = await notifyTrusteeAction({
      alertType: 'agent_offline_sustained',
      title,
      message,
      severity: 'urgent',
      fromAgent: 'SENTINEL',
      entity: agentId,
      cooldownSeconds: SUSTAINED_COOLDOWN_SEC,
      fingerprintInput: `agent_offline_sustained|${agentId}|${reason}`,
      metadata: { agentId, provider, model, reason, outageMs, transition: 'sustained_outage' },
    });
    log(
      `[OFFLINE-WATCH] ${agentId} sustained outage urgent page: telegram=${result.telegram.ok} whatsapp=${result.whatsapp.ok} dedupe=${result.dedupe.reason}`,
      'agent-offline-alerts',
    );
  } catch (err: any) {
    log(`[OFFLINE-WATCH] sustained-outage notify failed for ${agentId}: ${err?.message ?? err}`, 'agent-offline-alerts');
  }
}

async function clearAgentDedupe(agentId: string): Promise<void> {
  // Resolve BOTH alert keys so a recovery + fresh outage inside the cooldown
  // window pages the Trustee immediately rather than getting suppressed.
  await Promise.allSettled([
    markAlertResolved({ alertType: 'trustee_action:agent_offline', entity: agentId, severity: 'high' }),
    markAlertResolved({ alertType: 'trustee_action:agent_offline_sustained', entity: agentId, severity: 'urgent' }),
  ]);
}

/**
 * Single watcher pass. Safe to call from a 1-minute scheduler tick — it
 * internally throttles to MIN_RUN_INTERVAL_MS so we don't burn provider
 * probe quota.
 */
export async function runAgentOfflineWatch(opts: { force?: boolean } = {}): Promise<{
  ran: boolean;
  transitions: number;
  recoveries: number;
  escalations: number;
}> {
  const now = Date.now();
  if (!opts.force && now - lastRunAt < MIN_RUN_INTERVAL_MS) {
    return { ran: false, transitions: 0, recoveries: 0, escalations: 0 };
  }
  lastRunAt = now;

  if (!hydrated) {
    await hydrateFromRegistry();
    hydrated = true;
  }

  let probes;
  let agentResults: Map<string, AgentProbeResult>;
  try {
    probes = await runProviderProbes();
    agentResults = await runAgentSelfTests(
      AGENT_MODEL_ASSIGNMENTS,
      probes,
      { staticOffline: STATIC_OFFLINE_AGENTS, concurrency: 6 },
    );
  } catch (err: any) {
    log(`[OFFLINE-WATCH] Probe run failed: ${err?.message ?? err}`, 'agent-offline-alerts');
    return { ran: true, transitions: 0, recoveries: 0, escalations: 0 };
  }

  let transitions = 0;
  let recoveries = 0;
  let escalations = 0;

  for (const [agentId, cfg] of Object.entries(AGENT_MODEL_ASSIGNMENTS)) {
    if (STATIC_OFFLINE_AGENTS[agentId]) continue;
    const agentProbe = agentResults.get(agentId);
    const providerProbe = probes[cfg.provider];
    const classification = classify(agentId, agentProbe, providerProbe);
    if (classification.status === 'static_offline') continue;

    const observed: AgentLiveStatus = classification.status;
    const prev = state.get(agentId);

    if (!prev) {
      // First observation post-hydration — record without firing.
      state.set(agentId, { status: observed, since: now, reason: classification.reason, escalated: false, lastPagedAt: 0 });
      continue;
    }

    if (prev.status === 'live' && observed === 'offline') {
      // The transition we care about. Honour the per-agent page floor so a
      // flapping agent can't spam Trustee on every probe pass.
      transitions++;
      const sincePage = now - (prev.lastPagedAt || 0);
      if (prev.lastPagedAt > 0 && sincePage < MIN_PAGE_INTERVAL_MS) {
        state.set(agentId, { status: 'offline', since: now, reason: classification.reason, escalated: false, lastPagedAt: prev.lastPagedAt });
        log(`[OFFLINE-WATCH] ${agentId} live->offline SUPPRESSED (last paged ${Math.round(sincePage / 60000)}m ago, floor ${MIN_PAGE_INTERVAL_MS / 60000}m)`, 'agent-offline-alerts');
        continue;
      }
      state.set(agentId, { status: 'offline', since: now, reason: classification.reason, escalated: false, lastPagedAt: now });
      await fireOfflineAlert(agentId, cfg.provider, cfg.model, classification.reason);
      continue;
    }

    if (prev.status === 'offline' && observed === 'live') {
      // Recovery — clear dedupe so the next outage pages immediately, but
      // KEEP lastPagedAt so a fast re-flap is still rate-limited. (Recovery
      // dedupe reset is for genuinely new outages hours later, not for
      // every 5-min probe bounce.)
      recoveries++;
      state.set(agentId, { status: 'live', since: now, reason: classification.reason, escalated: false, lastPagedAt: prev.lastPagedAt });
      await clearAgentDedupe(agentId);
      log(`[OFFLINE-WATCH] ${agentId} recovered (offline -> live), dedupe cleared`, 'agent-offline-alerts');
      continue;
    }

    if (prev.status === 'offline' && observed === 'offline') {
      // Sustained outage check.
      const outageMs = now - prev.since;
      if (!prev.escalated && outageMs >= SUSTAINED_OUTAGE_MS) {
        escalations++;
        state.set(agentId, { ...prev, reason: classification.reason, escalated: true, lastPagedAt: now });
        await fireSustainedOutageAlert(agentId, cfg.provider, cfg.model, classification.reason, outageMs);
      } else {
        // Refresh the reason in case it shifted (e.g. provider error message changed).
        state.set(agentId, { ...prev, reason: classification.reason });
      }
      continue;
    }

    // live -> live: no-op, but keep state fresh.
    state.set(agentId, { ...prev, status: observed, reason: classification.reason });
  }

  if (transitions > 0 || recoveries > 0 || escalations > 0) {
    log(
      `[OFFLINE-WATCH] pass complete: transitions=${transitions} recoveries=${recoveries} escalations=${escalations}`,
      'agent-offline-alerts',
    );
  }

  return { ran: true, transitions, recoveries, escalations };
}

/** Test-only — reset internal state so unit tests can simulate fresh boots. */
export function __resetAgentOfflineWatchStateForTests(): void {
  state.clear();
  hydrated = false;
  lastRunAt = 0;
}

/** Test-only — inject state directly so transitions can be exercised without a real probe. */
export function __seedAgentOfflineWatchStateForTests(
  agentId: string,
  s: AgentLiveStatus,
  sinceMsAgo = 0,
  reason = 'seed',
): void {
  state.set(agentId, { status: s, since: Date.now() - sinceMsAgo, reason, escalated: false, lastPagedAt: 0 });
  hydrated = true;
}

/** Test-only — read current watcher state for an agent. */
export function __getAgentOfflineWatchStateForTests(agentId: string): AgentWatchState | undefined {
  const v = state.get(agentId);
  return v ? { ...v } : undefined;
}
