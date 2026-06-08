/**
 * Task #526 — cross-provider fallback enters at the TOP model, not economy.
 *
 * Covers:
 *  - fallback-top-models registry: configured-top before verification, pinned
 *    resolved model after verification.
 *  - verifyTopFallbackModels: picks the configured top when it probes live,
 *    downgrades to the documented last-known-good when the top fails, and never
 *    selects a retired model.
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

const { verifyTopFallbackModels } = await import('../agent-self-test');
const {
  getResolvedTopFallbackModel,
  setResolvedTopFallbackModel,
  resetResolvedTopFallbackModels,
  PROVIDER_TOP_FALLBACK,
  OPENAI_TOP_FALLBACK,
  OPENAI_TOP_FALLBACK_LKG,
} = await import('../../utils/fallback-top-models');

const liveOpenAIReport: any = {
  openai: { provider: 'openai', status: 'live', usable: true, reason: 'Probe OK', latencyMs: 50 },
};

function okBody(text: string) {
  return {
    ok: true,
    status: 200,
    text: async () => text,
    json: async () => ({ choices: [{ message: { content: text } }] }),
  } as any;
}
function failBody(status: number) {
  return { ok: false, status, text: async () => 'nope', json: async () => ({}) } as any;
}

describe('fallback-top-models registry', () => {
  beforeEach(() => resetResolvedTopFallbackModels());

  it('returns the configured top model before any verification runs', () => {
    expect(getResolvedTopFallbackModel('openai')).toBe(OPENAI_TOP_FALLBACK);
    expect(getResolvedTopFallbackModel('claude')).toBe(PROVIDER_TOP_FALLBACK.claude.model);
  });

  it('returns undefined for a provider with no documented top tier', () => {
    expect(getResolvedTopFallbackModel('abacus')).toBeUndefined();
  });

  it('pins the resolved model after it is set', () => {
    setResolvedTopFallbackModel('openai', 'gpt-pinned');
    expect(getResolvedTopFallbackModel('openai')).toBe('gpt-pinned');
  });
});

describe('verifyTopFallbackModels', () => {
  beforeEach(() => resetResolvedTopFallbackModels());
  afterEach(() => vi.restoreAllMocks());

  it('selects the configured top model when it probes live', async () => {
    vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue(okBody('OK'));
    const results = await verifyTopFallbackModels(liveOpenAIReport);
    const openai = results.find(r => r.provider === 'openai')!;
    expect(openai.source).toBe('top');
    expect(openai.resolved).toBe(OPENAI_TOP_FALLBACK);
    expect(getResolvedTopFallbackModel('openai')).toBe(OPENAI_TOP_FALLBACK);
  });

  it('downgrades to the last-known-good model when the top model fails', async () => {
    vi.spyOn(globalThis, 'fetch' as any).mockImplementation((async (url: string, init: any) => {
      const model = JSON.parse(init.body).model;
      return model === OPENAI_TOP_FALLBACK ? failBody(404) : okBody('OK');
    }) as any);
    const results = await verifyTopFallbackModels(liveOpenAIReport);
    const openai = results.find(r => r.provider === 'openai')!;
    expect(openai.source).toBe('last-known-good');
    expect(openai.resolved).toBe(OPENAI_TOP_FALLBACK_LKG);
    expect(getResolvedTopFallbackModel('openai')).toBe(OPENAI_TOP_FALLBACK_LKG);
  });

  it('never selects a retired model — skips straight to the LKG', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue(okBody('OK'));
    const results = await verifyTopFallbackModels(liveOpenAIReport, new Set([OPENAI_TOP_FALLBACK]));
    const openai = results.find(r => r.provider === 'openai')!;
    expect(openai.resolved).toBe(OPENAI_TOP_FALLBACK_LKG);
    // The retired top model must never have been probed.
    const probedModels = fetchSpy.mock.calls.map((c: any) => JSON.parse(c[1].body).model);
    expect(probedModels).not.toContain(OPENAI_TOP_FALLBACK);
  });

  it('marks a provider unavailable (no probe) when its provider probe is unconfigured', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch' as any).mockResolvedValue(okBody('OK'));
    const results = await verifyTopFallbackModels({
      openai: { provider: 'openai', status: 'unconfigured', usable: false, reason: 'no key', latencyMs: 0 },
    } as any);
    const openai = results.find(r => r.provider === 'openai')!;
    expect(openai.source).toBe('unavailable');
    // Unconfigured provider must not be probed at all.
    const probedOpenAI = fetchSpy.mock.calls.some((c: any) => String(c[0]).includes('openai'));
    expect(probedOpenAI).toBe(false);
  });
});
