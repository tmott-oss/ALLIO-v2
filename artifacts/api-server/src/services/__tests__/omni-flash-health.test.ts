/**
 * Task #503 — Confirm Omni Flash stays healthy after deploy.
 *
 * SENTINEL and OPENCLAW (the background-monitoring layer) run on Google
 * Omni Flash (gemini-3.5-flash). Two regression guards live here:
 *
 *  1. The STATIC_PINNED_AGENTS guard in hydrateAgentModelOverrides() must
 *     make resolveAgentModelConfig('SENTINEL'|'OPENCLAW') keep resolving to
 *     gemini/gemini-3.5-flash even when a stale agent_upgrade_history row
 *     tries to flip them onto a (still-live) premium model like
 *     claude-sonnet-4-5. A live toModel would otherwise silently shadow the
 *     static assignment at hydrate time.
 *
 *  2. The per-agent self-test path must disable thinking (thinkingBudget=0)
 *     for the gemini-3.5* family, so the probe gets real text instead of an
 *     all-thought-tokens empty reply that would falsely mark the agent
 *     offline. The thinking-mandatory Pro tier must NOT take that branch.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Stale agent_upgrade_history rows: both pinned agents flipped to a LIVE
// premium model (claude-sonnet-4-5, NOT in RETIRED_OVERRIDE_MODELS), plus one
// ordinary agent whose override should be honored to prove hydrate still works.
const STALE_ROWS = [
  { agentId: 'SENTINEL', toProvider: 'claude', toModel: 'claude-sonnet-4-5-20250929', appliedAt: new Date('2026-05-21T00:00:00Z') },
  { agentId: 'OPENCLAW', toProvider: 'claude', toModel: 'claude-sonnet-4-5-20250929', appliedAt: new Date('2026-05-21T00:00:00Z') },
  { agentId: 'MUSE', toProvider: 'openai', toModel: 'gpt-4o', appliedAt: new Date('2026-05-21T00:00:00Z') },
];

vi.mock('../../db', () => ({
  db: {
    select: () => ({
      from: () => ({
        orderBy: async () => STALE_ROWS,
      }),
    }),
  },
}));

vi.mock('../../utils/provider-keys', () => ({
  resolveGeminiKey: () => 'test-key',
  resolveOpenAIKey: () => 'test-key',
  resolveAnthropicKey: () => 'test-key',
  hasOpenRouterKey: () => true,
  hasHuggingFaceKey: () => true,
  hasAbacusKey: () => true,
}));

const { hydrateAgentModelOverrides, resolveAgentModelConfig } = await import('../sentinel-orchestrator');
const { runAgentSelfTests, invalidateAgentSelfTestCache } = await import('../agent-self-test');

describe('Omni Flash pin — STATIC_PINNED_AGENTS guard', () => {
  it('keeps SENTINEL and OPENCLAW on gemini/gemini-3.5-flash despite a stale live override row', async () => {
    await hydrateAgentModelOverrides();

    for (const agentId of ['SENTINEL', 'OPENCLAW']) {
      const cfg = resolveAgentModelConfig(agentId);
      expect(cfg.provider).toBe('gemini');
      expect(cfg.model).toBe('gemini-3.5-flash');
    }
  });

  it('still applies overrides for non-pinned agents (hydrate is working)', async () => {
    await hydrateAgentModelOverrides();
    const cfg = resolveAgentModelConfig('MUSE');
    expect(cfg.provider).toBe('openai');
    expect(cfg.model).toBe('gpt-4o');
  });
});

describe('Omni Flash self-test — gemini-3.5* thinkingBudget=0', () => {
  const liveGeminiReport: any = {
    gemini: { provider: 'gemini', status: 'live', usable: true, reason: 'Probe OK', latencyMs: 100 },
  };

  beforeEach(() => {
    invalidateAgentSelfTestCache();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function bodyOf(fetchSpy: ReturnType<typeof vi.spyOn>): any {
    const init = (fetchSpy.mock.calls[0]?.[1] ?? {}) as RequestInit;
    return JSON.parse(String(init.body));
  }

  it('disables thinking for a gemini-3.5-flash agent so the probe returns text', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => 'OK',
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
    } as any);

    const results = await runAgentSelfTests(
      { SENTINEL: { provider: 'gemini', model: 'gemini-3.5-flash' } },
      liveGeminiReport,
      { force: true, concurrency: 1 },
    );

    expect(results.get('SENTINEL')!.status).toBe('live');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = bodyOf(fetchSpy);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('does NOT disable thinking for the thinking-mandatory Pro tier (gemini-3.1-pro-preview)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => 'OK',
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
    } as any);

    await runAgentSelfTests(
      { ATLAS: { provider: 'gemini', model: 'gemini-3.1-pro-preview' } },
      liveGeminiReport,
      { force: true, concurrency: 1 },
    );

    const body = bodyOf(fetchSpy);
    expect(body.generationConfig.thinkingConfig).toBeUndefined();
  });
});
