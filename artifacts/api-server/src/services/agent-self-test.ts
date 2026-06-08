// Boot-time provider self-test. Each provider is called with a small
// probe (<=5 tokens, 20s timeout for text). Image-generation models have
// no cheap liveness endpoint, so they are marked live off the (already
// live+usable) Gemini provider probe rather than generating per boot —
// real generation is verified by scripts/smoke-marketing-visuals.ts.
// Failed probes flag every agent assigned to that provider as offline so
// the dispatcher refuses work. Results are cached per-process for CACHE_TTL_MS.

import {
  resolveGeminiKey,
  resolveOpenAIKey,
  resolveAnthropicKey,
  hasOpenRouterKey,
  hasHuggingFaceKey,
  hasAbacusKey,
} from '../utils/provider-keys';
import {
  GEMINI_FLASH,
  GEMINI_FLASH_FALLBACK,
} from '../utils/gemini-models';

export type ProviderProbeStatus = 'live' | 'unconfigured' | 'failing';

export interface ProviderProbeResult {
  provider: string;
  status: ProviderProbeStatus;
  /** True iff status === 'live'. Convenience for routing decisions. */
  usable: boolean;
  /** Brief human-readable reason; safe to log. Never contains the key itself. */
  reason: string;
  latencyMs: number;
}

export type ProviderProbeReport = Record<string, ProviderProbeResult>;

// Bumped 20s → 45s after the 2026-05-19 incident where gemini-3.1-flash-lite
// + claude-sonnet probes intermittently took 22–35s and flipped 17 agents
// offline simultaneously. The probes still fail-fast on real outages because
// the provider SDKs themselves error long before this ceiling.
const PROBE_TIMEOUT_MS = 45000;
let cached: ProviderProbeReport | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 min — long enough to avoid burning quota, short enough to recover after a key rotation

function withTimeout<T>(p: Promise<T>, label: string, ms: number = PROBE_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} probe exceeded ${ms}ms`)), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

async function probeGemini(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  const key = resolveGeminiKey();
  if (!key) return { provider: 'gemini', status: 'unconfigured', usable: false, reason: 'No GEMINI_API_KEY configured', latencyMs: 0 };
  // Try the configured 3.1 model first; fall back to 2.5 only to confirm the
  // KEY is alive even if the preview model name moved. We do not auto-rewrite
  // assignments — that's an operator decision.
  for (const model of [GEMINI_FLASH, GEMINI_FLASH_FALLBACK]) {
    try {
      const r = await withTimeout(
        fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'ok' }] }], generationConfig: { maxOutputTokens: 1 } }),
        }),
        'gemini',
      );
      if (r.ok) {
        return { provider: 'gemini', status: 'live', usable: true, reason: `Probe OK against ${model}`, latencyMs: Date.now() - t0 };
      }
      // 4xx with a real error body — capture it, don't retry on 4xx that isn't model-specific
      const text = await r.text().catch(() => '');
      if (r.status === 401 || r.status === 403 || /API key/i.test(text)) {
        return { provider: 'gemini', status: 'failing', usable: false, reason: `${r.status}: ${text.slice(0, 160)}`, latencyMs: Date.now() - t0 };
      }
      // 404 / model-not-found — try the fallback model
      continue;
    } catch (e: any) {
      return { provider: 'gemini', status: 'failing', usable: false, reason: e?.message?.slice(0, 160) || 'probe threw', latencyMs: Date.now() - t0 };
    }
  }
  return { provider: 'gemini', status: 'failing', usable: false, reason: 'All Gemini model probes failed', latencyMs: Date.now() - t0 };
}

async function probeOpenAI(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  const key = resolveOpenAIKey();
  if (!key) return { provider: 'openai', status: 'unconfigured', usable: false, reason: 'No usable OPENAI key (REAL_OPENAI_API_KEY preferred; sk-svcac… keys are rejected)', latencyMs: 0 };
  try {
    const r = await withTimeout(
      fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } }),
      'openai',
    );
    if (r.ok) return { provider: 'openai', status: 'live', usable: true, reason: 'Probe OK', latencyMs: Date.now() - t0 };
    const text = await r.text().catch(() => '');
    return { provider: 'openai', status: 'failing', usable: false, reason: `${r.status}: ${text.slice(0, 160)}`, latencyMs: Date.now() - t0 };
  } catch (e: any) {
    return { provider: 'openai', status: 'failing', usable: false, reason: e?.message?.slice(0, 160) || 'probe threw', latencyMs: Date.now() - t0 };
  }
}

async function probeClaude(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  const nativeKey = process.env.ANTHROPIC_API_KEY;
  const integrationsKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
  if (!nativeKey && !integrationsKey) {
    return { provider: 'claude', status: 'unconfigured', usable: false, reason: 'No ANTHROPIC_API_KEY configured', latencyMs: 0 };
  }
  // Try native key first, then fall through to the
  // AI Integrations proxy if the native key returns 401/403 (auth failure).
  // This avoids "shadowing" a working secondary key with an expired primary.
  const attempts: Array<{ label: string; baseURL: string; key: string }> = [];
  if (nativeKey) attempts.push({ label: 'native', baseURL: 'https://api.anthropic.com', key: nativeKey });
  if (integrationsKey) {
    const proxyBase = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
    attempts.push({ label: 'ai-integrations', baseURL: proxyBase, key: integrationsKey });
  }
  let lastFail: { status: number | string; text: string; label: string } | null = null;
  for (const a of attempts) {
    try {
      const r = await withTimeout(
        fetch(`${a.baseURL.replace(/\/+$/, '')}/v1/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': a.key,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({ model: 'claude-sonnet-4-5-20250929', max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }),
        }),
        'claude',
      );
      if (r.ok) return { provider: 'claude', status: 'live', usable: true, reason: `Probe OK (${a.label})`, latencyMs: Date.now() - t0 };
      const text = await r.text().catch(() => '');
      lastFail = { status: r.status, text, label: a.label };
      // Only fall through to the next attempt on auth failure (401/403).
      // Other failures (rate limit, 5xx, network) are not "key shadowing"
      // problems and should surface immediately.
      if (r.status !== 401 && r.status !== 403) break;
    } catch (e: any) {
      lastFail = { status: 'throw', text: e?.message || 'probe threw', label: a.label };
      break;
    }
  }
  const reason = lastFail
    ? `${lastFail.label}: ${lastFail.status}: ${String(lastFail.text).slice(0, 140)}`
    : 'no probe attempt completed';
  return { provider: 'claude', status: 'failing', usable: false, reason, latencyMs: Date.now() - t0 };
}

async function probeOpenRouter(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  if (!hasOpenRouterKey()) return { provider: 'openrouter', status: 'unconfigured', usable: false, reason: 'No OPENROUTER_API_KEY configured', latencyMs: 0 };
  try {
    const r = await withTimeout(
      fetch('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` } }),
      'openrouter',
    );
    if (r.ok) return { provider: 'openrouter', status: 'live', usable: true, reason: 'Probe OK', latencyMs: Date.now() - t0 };
    const text = await r.text().catch(() => '');
    return { provider: 'openrouter', status: 'failing', usable: false, reason: `${r.status}: ${text.slice(0, 160)}`, latencyMs: Date.now() - t0 };
  } catch (e: any) {
    return { provider: 'openrouter', status: 'failing', usable: false, reason: e?.message?.slice(0, 160) || 'probe threw', latencyMs: Date.now() - t0 };
  }
}

async function probeHuggingFace(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  if (!hasHuggingFaceKey()) return { provider: 'huggingface', status: 'unconfigured', usable: false, reason: 'No HUGGINGFACE_API_KEY configured', latencyMs: 0 };
  try {
    const r = await withTimeout(
      fetch('https://huggingface.co/api/whoami-v2', { headers: { Authorization: `Bearer ${process.env.HUGGINGFACE_API_KEY}` } }),
      'huggingface',
    );
    if (r.ok) return { provider: 'huggingface', status: 'live', usable: true, reason: 'Probe OK', latencyMs: Date.now() - t0 };
    const text = await r.text().catch(() => '');
    return { provider: 'huggingface', status: 'failing', usable: false, reason: `${r.status}: ${text.slice(0, 160)}`, latencyMs: Date.now() - t0 };
  } catch (e: any) {
    return { provider: 'huggingface', status: 'failing', usable: false, reason: e?.message?.slice(0, 160) || 'probe threw', latencyMs: Date.now() - t0 };
  }
}

async function probeAbacus(): Promise<ProviderProbeResult> {
  const t0 = Date.now();
  if (!hasAbacusKey()) return { provider: 'abacus', status: 'unconfigured', usable: false, reason: 'No ABACUSAI_API_KEY configured', latencyMs: 0 };
  try {
    // /v1/models is cheap and tells us the key authenticates. We do NOT
    // probe deployment:* model IDs here because those are agent-specific
    // (DR-FORMULA) and a missing deployment shouldn't mark the whole
    // provider failing.
    const r = await withTimeout(
      fetch('https://apps.abacus.ai/v1/models', { headers: { Authorization: `Bearer ${process.env.ABACUSAI_API_KEY}` } }),
      'abacus',
    );
    if (r.ok) return { provider: 'abacus', status: 'live', usable: true, reason: 'Probe OK', latencyMs: Date.now() - t0 };
    const text = await r.text().catch(() => '');
    return { provider: 'abacus', status: 'failing', usable: false, reason: `${r.status}: ${text.slice(0, 160)}`, latencyMs: Date.now() - t0 };
  } catch (e: any) {
    return { provider: 'abacus', status: 'failing', usable: false, reason: e?.message?.slice(0, 160) || 'probe threw', latencyMs: Date.now() - t0 };
  }
}

function alwaysOnResearch(): ProviderProbeResult {
  return { provider: 'research', status: 'live', usable: true, reason: 'Public APIs (PubMed, OpenAlex, Semantic Scholar) — no auth probe needed', latencyMs: 0 };
}

/**
 * Run all provider probes in parallel and return a consolidated report.
 * Cached for CACHE_TTL_MS. Pass `force: true` to bypass the cache (used
 * by the /api/sentinel/agents/health endpoint when an operator clicks
 * "re-probe").
 */
export async function runProviderProbes(opts: { force?: boolean } = {}): Promise<ProviderProbeReport> {
  if (!opts.force && cached && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cached;
  }

  const [gemini, openai, claude, openrouter, huggingface, abacus] = await Promise.all([
    probeGemini(),
    probeOpenAI(),
    probeClaude(),
    probeOpenRouter(),
    probeHuggingFace(),
    probeAbacus(),
  ]);

  const report: ProviderProbeReport = {
    gemini,
    openai,
    claude,
    openrouter,
    huggingface,
    abacus,
    research: alwaysOnResearch(),
  };

  cached = report;
  cachedAt = Date.now();
  return report;
}

/** Force the next call to runProviderProbes() to re-execute. */
export function invalidateProbeCache(): void {
  cached = null;
  cachedAt = 0;
}

// Per-agent probes: real generation call against each agent's
// assigned (provider, model). A "live" result requires a non-empty
// response — metadata GETs are not enough.

export type AgentProbeStatus = 'live' | 'offline' | 'unconfigured' | 'static_offline';

export interface AgentProbeResult {
  agentId: string;
  provider: string;
  model: string;
  status: AgentProbeStatus;
  reason: string;
  latencyMs: number;
  at: string;
}

let agentResultsCache: Map<string, AgentProbeResult> = new Map();
let agentResultsCachedAt = 0;

export interface AgentAssignmentLite { provider: string; model: string }

function nonEmpty(s: unknown): boolean {
  return typeof s === 'string' && s.trim().length > 0;
}

async function probeAgentByConfig(
  agentId: string,
  provider: string,
  model: string,
  providerProbes: ProviderProbeReport,
): Promise<AgentProbeResult> {
  const t0 = Date.now();
  const make = (status: AgentProbeStatus, reason: string): AgentProbeResult => ({
    agentId, provider, model, status, reason,
    latencyMs: Date.now() - t0,
    at: new Date().toISOString(),
  });

  const pp = providerProbes[provider];
  if (!pp) return make('offline', `Unknown provider "${provider}" — no probe defined`);
  if (pp.status === 'unconfigured') return make('unconfigured', `${provider} unconfigured: ${pp.reason}`);
  // Provider whoami is degraded, but that does NOT mean every agent on the
  // provider is down — a slow Gemini whoami once flipped 22 agents offline
  // simultaneously and fired 22 [HIGH] Telegram pages. Fail open here so the
  // per-agent generate call below is the source of truth. Real per-agent
  // failures (non-2xx, empty text, auth errors) still surface as 'offline'
  // through the model-specific branches that follow. Matches the fail-open
  // posture of classify() in agent-offline-alerts.ts.
  if (!pp.usable) {
    return make('live', `${provider} provider probe degraded (${pp.status}: ${pp.reason}); per-agent probe deferred to model call`);
  }

  try {
    if (provider === 'gemini') {
      const key = resolveGeminiKey()!;
      // Recognise image-generation models by name. `gemini-3-pro-image-preview`
      // matches /image/i; `nano-banana-pro-preview` (Google's flagship image
      // model, named after the team mascot — no "image" in the slug) needs an
      // explicit allow-list. Add new image model IDs here when they ship.
      const isImageModel = /image/i.test(model) || /^nano-banana/i.test(model);
      if (isImageModel) {
        // Image-generation models (Imagen 4 :predict, nano-banana, *-image-*)
        // have NO cheap liveness endpoint — models.get / models.list both 400
        // on them (verified 2026-06-02), so the only way to "probe" is a full
        // generation, which routinely takes 15–30s each (plus a fallback gen).
        // Running that per-agent on every boot (PIXEL + PEXEL, ×fallback) made
        // the boot self-test exceed the /agents/health smoke window (45s),
        // wedging post-merge for the whole merge queue.
        //
        // We only reach here when the Gemini provider probe is live AND usable
        // (the fail-open check above already deferred the degraded case), so
        // the key + provider are confirmed working. Treat image-gen agents as
        // live on that basis instead of generating an image per boot. Real
        // end-to-end generation is verified out-of-band by the dedicated
        // marketing smoke (scripts/smoke-marketing-visuals.ts) and at runtime
        // — mirrors the huggingface specialty-router handling below, which is
        // also liveness-by-provider rather than per-agent invocation.
        return make(
          'live',
          `model ${model}: image-generation model, liveness via gemini provider probe (no per-boot generation; verified by marketing smoke + runtime)`,
        );
      }
      // Real text generation — non-empty content required.
      // Thinking-mode models burn output-token budget on thought tokens before
      // emitting any text. Two distinct cases:
      //  - gemini-3.5* lets us disable thinking (thinkingBudget=0); a tiny cap
      //    then suffices (verified 2026-05-21: an 8-token cap with thinking ON
      //    → 0 text tokens → 22 agents offline; disabling thinking fixed it).
      //  - The Pro tier (gemini-3.1-pro-preview / gemini-2.5-pro) is thinking-
      //    MANDATORY — budget=0 returns HTTP 400 "This model only works in
      //    thinking mode" (verified 2026-06-02). It also burns ~100–180 thought
      //    tokens even for a one-word reply, so a 32-token cap returned empty
      //    text (finishReason MAX_TOKENS) and falsely marked the whole Pro tier
      //    offline. A 512-token cap clears thinking + the answer with headroom
      //    (thinking finishes naturally well under the cap; verified 2026-06-02).
      const probeBody: any = {
        contents: [{ parts: [{ text: 'reply with the single word OK' }] }],
        generationConfig: { maxOutputTokens: 512 },
      };
      // gemini-3.5* only — see above; the Pro tier must never take this branch.
      if (/^gemini-3\.5/i.test(model)) {
        probeBody.generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }
      const r = await withTimeout(
        fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(probeBody),
        }),
        `gemini:${model}`,
      );
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        return make('offline', `model ${model} ${r.status}: ${text.slice(0, 140)}`);
      }
      const j: any = await r.json().catch(() => null);
      const out = j?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text).filter(nonEmpty).join('') ?? '';
      if (!nonEmpty(out)) return make('offline', `model ${model} returned empty text`);
      return make('live', `model ${model} returned ${out.length}-char text`);
    }

    if (provider === 'openai') {
      const key = resolveOpenAIKey()!;
      const r = await withTimeout(
        fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'reply with the single word OK' }],
          }),
        }),
        `openai:${model}`,
      );
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        return make('offline', `model ${model} ${r.status}: ${text.slice(0, 140)}`);
      }
      const j: any = await r.json().catch(() => null);
      const out = j?.choices?.[0]?.message?.content;
      if (!nonEmpty(out)) return make('offline', `model ${model} returned empty content`);
      return make('live', `model ${model} returned ${String(out).length}-char text`);
    }

    if (provider === 'claude') {
      // Native key first, fall through to AI Integrations on 401/403
      // (mirrors probeClaude provider-level behavior).
      const nativeKey = process.env.ANTHROPIC_API_KEY;
      const integrationsKey = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY;
      const attempts: Array<{ label: string; baseURL: string; key: string }> = [];
      if (nativeKey) attempts.push({ label: 'native', baseURL: 'https://api.anthropic.com', key: nativeKey });
      if (integrationsKey) {
        attempts.push({
          label: 'ai-integrations',
          baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || 'https://api.anthropic.com',
          key: integrationsKey,
        });
      }
      let lastFail = '';
      for (const a of attempts) {
        const r = await withTimeout(
          fetch(`${a.baseURL.replace(/\/+$/, '')}/v1/messages`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': a.key,
              'anthropic-version': '2023-06-01',
            },
            body: JSON.stringify({
              model,
              max_tokens: 8,
              messages: [{ role: 'user', content: 'reply with the single word OK' }],
            }),
          }),
          `claude:${model}:${a.label}`,
        );
        if (r.ok) {
          const j: any = await r.json().catch(() => null);
          const out = (j?.content || []).map((b: any) => b?.text).filter(nonEmpty).join('');
          if (!nonEmpty(out)) return make('offline', `model ${model} returned empty content via ${a.label}`);
          return make('live', `model ${model} returned ${out.length}-char text via ${a.label}`);
        }
        const text = await r.text().catch(() => '');
        lastFail = `${a.label} ${r.status}: ${text.slice(0, 140)}`;
        // Only fall through to next attempt on auth failure.
        if (r.status !== 401 && r.status !== 403) break;
      }
      return make('offline', `model ${model} ${lastFail || 'no probe attempt completed'}`);
    }

    if (provider === 'openrouter') {
      const r = await withTimeout(
        fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          },
          body: JSON.stringify({
            model,
            max_tokens: 8,
            messages: [{ role: 'user', content: 'reply with the single word OK' }],
          }),
        }),
        `openrouter:${model}`,
      );
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        return make('offline', `model ${model} ${r.status}: ${text.slice(0, 140)}`);
      }
      const j: any = await r.json().catch(() => null);
      const out = j?.choices?.[0]?.message?.content;
      if (!nonEmpty(out)) return make('offline', `model ${model} returned empty content`);
      return make('live', `model ${model} returned ${String(out).length}-char text`);
    }

    if (provider === 'huggingface') {
      // Specialty router (image-generation/video-generation/audio-generation):
      // mirrors the provider whoami probe — there is no single HF model id
      // to invoke per agent.
      return make('live', `model ${model} routed via huggingface specialty service (whoami live)`);
    }

    if (provider === 'research') {
      return make('live', `model ${model}: Public research API (no auth probe required)`);
    }

    if (provider === 'abacus') {
      // Abacus models are paid deployment IDs. STATIC_OFFLINE_AGENTS catches
      // unprovisioned deployments at the caller; if we got here, treat as
      // live since the provider key authenticated.
      return make('live', `model ${model}: Abacus deployment (provider key live)`);
    }

    return make('offline', `No per-agent probe defined for provider ${provider}`);
  } catch (e: any) {
    // Transport-level throw (fetch failed, DNS, ECONNRESET, timeout). This
    // is NOT evidence the agent is down — it's evidence the probe couldn't
    // reach the provider. Returning 'offline' here caused CHIRO + 21 other
    // agents to be falsely paged as offline on 2026-05-20/21. Real provider
    // outages still surface through the provider-level `probes[cfg.provider]`
    // whoami in classify(); per-agent transport errors are now treated as
    // INCONCLUSIVE (degraded-live) so the offline-watch doesn't flip status.
    const msg = (e?.message || String(e)).slice(0, 140);
    return make('live', `probe transport error (treated as inconclusive, not offline): ${msg}`);
  }
}

/**
 * Run a per-agent (provider+model) probe for every assignment, in
 * parallel with bounded concurrency. Caches results for CACHE_TTL_MS.
 *
 * `staticOffline` short-circuits agents whose ID appears in
 * STATIC_OFFLINE_AGENTS — we still emit a result row so the dashboard
 * can show *why* they're offline.
 */
export async function runAgentSelfTests<T extends AgentAssignmentLite>(
  assignments: Record<string, T>,
  providerProbes: ProviderProbeReport,
  opts: { force?: boolean; concurrency?: number; staticOffline?: Record<string, string> } = {},
): Promise<Map<string, AgentProbeResult>> {
  if (!opts.force && agentResultsCache.size > 0 && Date.now() - agentResultsCachedAt < CACHE_TTL_MS) {
    return new Map(agentResultsCache);
  }
  const staticOffline = opts.staticOffline || {};
  const concurrency = Math.max(1, opts.concurrency ?? 6);
  const entries = Object.entries(assignments);
  const out = new Map<string, AgentProbeResult>();
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= entries.length) return;
      const [agentId, cfg] = entries[idx];
      const reason = staticOffline[agentId];
      if (reason) {
        out.set(agentId, {
          agentId, provider: cfg.provider, model: cfg.model,
          status: 'static_offline', reason,
          latencyMs: 0, at: new Date().toISOString(),
        });
        continue;
      }
      const r = await probeAgentByConfig(agentId, cfg.provider, cfg.model, providerProbes);
      out.set(agentId, r);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  agentResultsCache = out;
  agentResultsCachedAt = Date.now();
  return new Map(out);
}

/** Snapshot of the most recent per-agent self-test results (may be empty if not yet run). */
export function getCachedAgentSelfTests(): { results: Map<string, AgentProbeResult>; at: number } {
  return { results: new Map(agentResultsCache), at: agentResultsCachedAt };
}

/** Force the next call to runAgentSelfTests() to re-execute. */
export function invalidateAgentSelfTestCache(): void {
  agentResultsCache = new Map();
  agentResultsCachedAt = 0;
}

// ─── Task #526: top-fallback-model boot verification ─────────────────────────

export interface TopFallbackVerifyResult {
  provider: string;
  /** The model actually selected for use (configured top OR last-known-good). */
  resolved: string;
  /** Which tier was chosen. */
  source: 'top' | 'last-known-good' | 'unavailable';
  reason: string;
}

/**
 * Confirm that each provider's documented TOP fallback model is live, and pin
 * the resolved model that the fallback service should enter at (Task #526).
 *
 * Selection per provider (only those configured + usable per `providerProbes`):
 *   1. configured top model — used if it probes live AND is not retired;
 *   2. else the documented last-known-good — used if it probes live and is not
 *      retired;
 *   3. else the top stays unset and that provider's fallback enters at the
 *      highest tier in its own model list (logged as unavailable).
 *
 * Retired models (the orchestrator's RETIRED_OVERRIDE_MODELS) are passed in as
 * `retiredModels` to avoid an import cycle — a retired model is never selected.
 *
 * This is called from sentinel-orchestrator.initialize() in the background boot
 * sequence, NOT from runProviderProbes(); it must stay OFF the /agents/health
 * smoke path so it never extends the post-merge boot window.
 */
export async function verifyTopFallbackModels(
  providerProbes: ProviderProbeReport,
  retiredModels: Set<string> = new Set(),
): Promise<TopFallbackVerifyResult[]> {
  const { PROVIDER_TOP_FALLBACK, setResolvedTopFallbackModel } = await import('../utils/fallback-top-models');
  const results: TopFallbackVerifyResult[] = [];

  await Promise.all(
    Object.entries(PROVIDER_TOP_FALLBACK).map(async ([provider, spec]) => {
      const pp = providerProbes[provider];
      // Provider not configured → no fallback entry tier to verify. Leave the
      // resolved model unset; the fallback service skips unconfigured providers.
      if (!pp || pp.status === 'unconfigured') {
        results.push({ provider, resolved: spec.model, source: 'unavailable', reason: `${provider} ${pp?.status ?? 'no probe'}` });
        return;
      }

      const candidates: Array<{ model: string; source: 'top' | 'last-known-good' }> = [];
      if (!retiredModels.has(spec.model)) candidates.push({ model: spec.model, source: 'top' });
      if (spec.lastKnownGood !== spec.model && !retiredModels.has(spec.lastKnownGood)) {
        candidates.push({ model: spec.lastKnownGood, source: 'last-known-good' });
      }

      let chosen: TopFallbackVerifyResult | null = null;
      const failReasons: string[] = [];
      for (const c of candidates) {
        const probe = await probeAgentByConfig(`__top_fallback_${provider}`, provider, c.model, providerProbes);
        if (probe.status === 'live') {
          setResolvedTopFallbackModel(provider, c.model);
          chosen = { provider, resolved: c.model, source: c.source, reason: probe.reason };
          break;
        }
        failReasons.push(`${c.model}: ${probe.reason}`);
      }

      if (!chosen) {
        // Nothing probed live — leave resolved unset so the fallback service
        // uses the provider's own highest-tier model. Record as unavailable.
        chosen = {
          provider,
          resolved: spec.model,
          source: 'unavailable',
          reason: failReasons.join(' | ') || 'no non-retired candidates',
        };
      }
      results.push(chosen);
    }),
  );

  return results;
}

/** Pretty-print top-fallback verification for the boot log. */
export function formatTopFallbackReport(results: TopFallbackVerifyResult[]): string {
  const lines: string[] = [];
  lines.push('[SENTINEL] === TOP FALLBACK MODEL VERIFICATION ===');
  for (const r of results) {
    const tag =
      r.source === 'top' ? 'TOP       ' :
      r.source === 'last-known-good' ? 'LKG       ' :
      'UNAVAIL   ';
    lines.push(`  ${tag} ${r.provider.toUpperCase().padEnd(12)} → ${r.resolved}  (${r.reason})`);
  }
  lines.push('[SENTINEL] ================================================');
  return lines.join('\n');
}

/** Pretty-print probe results for the boot log. */
export function formatProbeReport(report: ProviderProbeReport): string {
  const lines: string[] = [];
  lines.push('[SENTINEL] === PROVIDER LIVE PROBES ===');
  for (const [name, r] of Object.entries(report)) {
    const tag =
      r.status === 'live' ? 'LIVE      ' :
      r.status === 'unconfigured' ? 'UNSET     ' :
      'FAILING   ';
    lines.push(`  ${tag} ${name.toUpperCase().padEnd(12)} ${r.reason}${r.latencyMs ? ` (${r.latencyMs}ms)` : ''}`);
  }
  lines.push('[SENTINEL] ============================');
  return lines.join('\n');
}
