/**
 * Regression tests for Task #354 — the per-agent probe fail-open at
 * agent-self-test.ts::probeAgentByConfig (line ~292).
 *
 * When the provider whoami report is degraded (`usable=false`), the per-agent
 * probe must NOT immediately mark the agent offline. It must fail open
 * (status='live') and defer the verdict to the actual generateContent call.
 * Conversely, when the provider is healthy and generateContent returns a
 * non-2xx, the per-agent probe must still report offline.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/provider-keys', () => ({
  resolveGeminiKey: () => 'test-key',
  resolveOpenAIKey: () => 'test-key',
  resolveAnthropicKey: () => 'test-key',
  hasOpenRouterKey: () => true,
  hasHuggingFaceKey: () => true,
  hasAbacusKey: () => true,
}));

const { runAgentSelfTests, invalidateAgentSelfTestCache } = await import('../agent-self-test');

const degradedGeminiReport: any = {
  gemini: {
    provider: 'gemini',
    status: 'failing',
    usable: false,
    reason: 'gemini probe exceeded 45000ms',
    latencyMs: 45_001,
  },
};

const liveGeminiReport: any = {
  gemini: {
    provider: 'gemini',
    status: 'live',
    usable: true,
    reason: 'Probe OK',
    latencyMs: 100,
  },
};

const ASSIGNMENTS = {
  TEST_AGENT: { provider: 'gemini', model: 'gemini-3-flash-preview' },
} as const;

describe('probeAgentByConfig fail-open behaviour', () => {
  beforeEach(() => {
    invalidateAgentSelfTestCache();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns live (deferred) when the provider probe is degraded, without calling the model', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch' as any).mockImplementation((async () => {
      throw new Error('fetch should NOT be called when provider probe is degraded');
    }) as any);

    const results = await runAgentSelfTests(ASSIGNMENTS, degradedGeminiReport, { force: true, concurrency: 1 });
    const r = results.get('TEST_AGENT');
    expect(r).toBeDefined();
    expect(r!.status).toBe('live');
    expect(r!.reason).toMatch(/degraded/i);
    expect(r!.reason).toMatch(/deferred/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns offline when the provider is healthy but generateContent returns non-2xx', async () => {
    vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'internal server error',
      json: async () => ({}),
    } as any);

    const results = await runAgentSelfTests(ASSIGNMENTS, liveGeminiReport, { force: true, concurrency: 1 });
    const r = results.get('TEST_AGENT');
    expect(r).toBeDefined();
    expect(r!.status).toBe('offline');
    expect(r!.reason).toMatch(/500/);
  });

  it('returns offline when the provider is healthy but generateContent returns empty text', async () => {
    vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({ candidates: [{ content: { parts: [{ text: '' }] } }] }),
    } as any);

    const results = await runAgentSelfTests(ASSIGNMENTS, liveGeminiReport, { force: true, concurrency: 1 });
    const r = results.get('TEST_AGENT');
    expect(r).toBeDefined();
    expect(r!.status).toBe('offline');
  });
});
