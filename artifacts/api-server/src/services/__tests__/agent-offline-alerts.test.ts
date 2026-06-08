/**
 * Regression tests for Task #354.
 *
 * Two 2026-05-20 fixes — the fail-open branch in
 * `agent-offline-alerts.ts::classify()` and the matching short-circuit in
 * `agent-self-test.ts::probeAgentByConfig` (line ~292) — stopped a single
 * slow Gemini whoami probe from cascading 22 [HIGH] Telegram pages.
 *
 * These tests pin that behaviour:
 *   1. Provider whoami degraded + per-agent probe inconclusive  →
 *      NO Trustee page is fired.
 *   2. Provider whoami degraded + per-agent probe genuinely offline →
 *      Trustee page IS fired (so the fix doesn't hide real outages).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Stub the heavy server bootstrap — agent-offline-alerts imports `log`
// from ../index, and importing the real index spins up Express/sentinel/etc.
vi.mock('../../index', () => ({
  log: vi.fn(),
}));

// Mock the probe layer so each test feeds a synthetic provider/agent result.
vi.mock('../agent-self-test', () => ({
  runProviderProbes: vi.fn(),
  runAgentSelfTests: vi.fn(),
}));

// Mock the Trustee paging surface — we assert against it directly.
const notifyTrusteeActionMock = vi.fn(async (..._args: any[]) => ({
  telegram: { ok: true },
  whatsapp: { ok: true },
  dedupe: { reason: 'fired' },
}));
// Phase 4: trustee-alerts.ts was deleted; agent-offline-alerts now
// imports notifyTrusteeAction from ./agent-trustee-compat (the shim
// that emits agent.health.degraded events for OPENCLAW to pull).
vi.mock('../agent-trustee-compat', () => ({
  notifyTrusteeAction: notifyTrusteeActionMock,
}));

vi.mock('../sentinel-alert-dedupe', () => ({
  markAlertResolved: vi.fn(async () => undefined),
}));

// Lock the assignments map to a single deterministic agent so the watcher
// loop has exactly one row to evaluate (regardless of how the live
// AGENT_MODEL_ASSIGNMENTS map grows in the future).
vi.mock('../sentinel-orchestrator', () => ({
  AGENT_MODEL_ASSIGNMENTS: {
    TEST_AGENT: { provider: 'gemini', model: 'gemini-3-flash-preview', specialty: [] },
  },
  STATIC_OFFLINE_AGENTS: {} as Record<string, string>,
}));

// Import AFTER the mocks are registered.
const {
  runAgentOfflineWatch,
  __resetAgentOfflineWatchStateForTests,
  __seedAgentOfflineWatchStateForTests,
} = await import('../agent-offline-alerts');
const { runProviderProbes, runAgentSelfTests } = await import('../agent-self-test');

const runProviderProbesMock = vi.mocked(runProviderProbes);
const runAgentSelfTestsMock = vi.mocked(runAgentSelfTests);

function liveAgentResult() {
  return {
    agentId: 'TEST_AGENT',
    provider: 'gemini',
    model: 'gemini-3-flash-preview',
    status: 'live' as const,
    reason: 'per-agent generateContent OK',
    latencyMs: 42,
    at: new Date().toISOString(),
  };
}

function offlineAgentResult(reason = '500: upstream error') {
  return {
    agentId: 'TEST_AGENT',
    provider: 'gemini',
    model: 'gemini-3-flash-preview',
    status: 'offline' as const,
    reason,
    latencyMs: 1234,
    at: new Date().toISOString(),
  };
}

const degradedProviderReport = {
  gemini: {
    provider: 'gemini',
    status: 'failing' as const,
    usable: false,
    reason: 'gemini probe exceeded 45000ms',
    latencyMs: 45_001,
  },
};

const liveProviderReport = {
  gemini: {
    provider: 'gemini',
    status: 'live' as const,
    usable: true,
    reason: 'Probe OK',
    latencyMs: 100,
  },
};

describe('agent-offline-alerts classify() fail-open behaviour', () => {
  beforeEach(() => {
    __resetAgentOfflineWatchStateForTests();
    notifyTrusteeActionMock.mockClear();
    runProviderProbesMock.mockReset();
    runAgentSelfTestsMock.mockReset();
  });

  it('does NOT page Trustee when the provider whoami is degraded but the per-agent probe is healthy', async () => {
    // Seed the agent as known-live so any flip would count as a transition.
    __seedAgentOfflineWatchStateForTests('TEST_AGENT', 'live', 60_000, 'seed:live');

    runProviderProbesMock.mockResolvedValue(degradedProviderReport as any);
    runAgentSelfTestsMock.mockResolvedValue(new Map([['TEST_AGENT', liveAgentResult()]]));

    const result = await runAgentOfflineWatch({ force: true });

    expect(result.ran).toBe(true);
    expect(result.transitions).toBe(0);
    expect(notifyTrusteeActionMock).not.toHaveBeenCalled();
  });

  it('does NOT page Trustee when the provider whoami is degraded and there is no per-agent probe row at all', async () => {
    // This mirrors the original 2026-05-20 cascade: the provider whoami
    // failed and (because the probe layer fell over) we got an empty
    // agent-results map. The fail-open branch must treat this as live.
    __seedAgentOfflineWatchStateForTests('TEST_AGENT', 'live', 60_000, 'seed:live');

    runProviderProbesMock.mockResolvedValue(degradedProviderReport as any);
    runAgentSelfTestsMock.mockResolvedValue(new Map());

    const result = await runAgentOfflineWatch({ force: true });

    expect(result.transitions).toBe(0);
    expect(notifyTrusteeActionMock).not.toHaveBeenCalled();
  });

  it('DOES page Trustee when the per-agent probe itself returns offline (real outage still surfaces)', async () => {
    __seedAgentOfflineWatchStateForTests('TEST_AGENT', 'live', 60_000, 'seed:live');

    // Provider can even be healthy — what matters is the per-agent result.
    runProviderProbesMock.mockResolvedValue(liveProviderReport as any);
    runAgentSelfTestsMock.mockResolvedValue(
      new Map([['TEST_AGENT', offlineAgentResult('500: upstream blew up')]]),
    );

    const result = await runAgentOfflineWatch({ force: true });

    expect(result.transitions).toBe(1);
    expect(notifyTrusteeActionMock).toHaveBeenCalledTimes(1);
    const call = (notifyTrusteeActionMock.mock.calls as any[])[0][0] as any;
    expect(call.alertType).toBe('agent_offline');
    expect(call.entity).toBe('TEST_AGENT');
    expect(call.severity).toBe('high');
    expect(String(call.message)).toContain('500: upstream blew up');
  });

  it('DOES page Trustee when the per-agent probe is offline AND the provider whoami is also degraded', async () => {
    // Worst case: the provider is genuinely down and the per-agent call
    // also fails. We must not double-suppress.
    __seedAgentOfflineWatchStateForTests('TEST_AGENT', 'live', 60_000, 'seed:live');

    runProviderProbesMock.mockResolvedValue(degradedProviderReport as any);
    runAgentSelfTestsMock.mockResolvedValue(
      new Map([['TEST_AGENT', offlineAgentResult('401: bad key')]]),
    );

    const result = await runAgentOfflineWatch({ force: true });

    expect(result.transitions).toBe(1);
    expect(notifyTrusteeActionMock).toHaveBeenCalledTimes(1);
  });
});
