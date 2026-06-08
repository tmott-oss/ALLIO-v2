/**
 * Top-tier fallback models per provider for the central AI fallback service.
 *
 * Why this file exists (Task #526 — "Use top model, not cheapest, on
 * cross-provider fallback"):
 *   The fallback chain (Gemini → Claude → OpenAI → OpenRouter → Ollama) used
 *   to RESTART at each fallback provider's CHEAPEST (economy) tier. Top-tier
 *   models are generally more accurate, hallucinate less, and are often
 *   cheaper to operate than the multi-hop economy→standard→premium escalation
 *   they replace. So when an agent's PRIMARY model fails and the chain moves
 *   to a *different* provider, that provider now enters at its TOP model.
 *
 * What this does NOT change:
 *   - The provider ORDER (Gemini → Claude → OpenAI → OpenRouter → Ollama).
 *   - Any agent's deliberately-assigned PRIMARY model (see
 *     AGENT_MODEL_ASSIGNMENTS / resolveAgentModelConfig). An agent assigned a
 *     cheap economy model keeps it as its primary; only the *fallback entry
 *     tier* of OTHER providers changes.
 *   - Image/video routing (Imagen/Veo/nano-banana) — text/chat only.
 *
 * ── How to bump a provider's top model when a better one ships ──────────────
 *   1. Change the constant below (or set the matching env override, e.g.
 *      OPENAI_TOP_FALLBACK_MODEL=gpt-5) — no redeploy needed for the override.
 *   2. The boot self-test (agent-self-test.ts::verifyTopFallbackModels) probes
 *      each top model live on every boot. If the new top model does NOT
 *      respond, it is logged/flagged and the system automatically uses the
 *      documented LAST-KNOWN-GOOD tier instead of failing.
 *   3. Once the new model is verified live in the boot log, the *_LKG fallback
 *      can be advanced to the previous top in a follow-up.
 *
 * Every constant is env-overridable so an operator can pin/roll back without a
 * redeploy. IDs were chosen as of 2026-06-02; verify live before pinning a new
 * one (mirror the gemini-models.ts verification convention).
 */

import { GEMINI_PRO, GEMINI_PRO_FALLBACK } from './gemini-models';

/** A provider's top fallback model plus its last-known-good downgrade target. */
export interface TopFallbackSpec {
  /** Provider's configured top model (env-overridable). */
  model: string;
  /** Documented fallback used if `model` fails the boot verification probe. */
  lastKnownGood: string;
}

// ── Gemini ──────────────────────────────────────────────────────────────────
// Top = GEMINI_PRO (gemini-3.1-pro-preview as of 2026-06-02), already the
// deep-reasoning tier and env-overridable via GEMINI_PRO_MODEL. LKG =
// gemini-2.5-pro (GEMINI_PRO_FALLBACK). NOTE: the Pro tier is thinking-
// MANDATORY — probes must allow a token budget (the boot self-test already
// uses a 512-token cap; never probe it with thinkingBudget=0).
export const GEMINI_TOP_FALLBACK = process.env.GEMINI_TOP_FALLBACK_MODEL || GEMINI_PRO;
export const GEMINI_TOP_FALLBACK_LKG = process.env.GEMINI_TOP_FALLBACK_LKG_MODEL || GEMINI_PRO_FALLBACK;

// ── OpenAI ────────────────────────────────────────────────────────────────
// Top = gpt-4.1 — the documented premium tier above gpt-4o (was hard-coded as
// the standard tier). Verify live against the project's OpenAI key; the boot
// self-test downgrades to the LKG (gpt-4o) automatically if gpt-4.1 is
// unavailable on the key.
export const OPENAI_TOP_FALLBACK = process.env.OPENAI_TOP_FALLBACK_MODEL || 'gpt-4.1';
export const OPENAI_TOP_FALLBACK_LKG = process.env.OPENAI_TOP_FALLBACK_LKG_MODEL || 'gpt-4o';

// ── Anthropic (claude) ──────────────────────────────────────────────────────
// Top = claude-sonnet-4-5-20250929, the verified default top tier. Upgrade
// target once verified live: claude-opus (set ANTHROPIC_TOP_FALLBACK_MODEL to
// the opus ID after confirming it responds on the project's key). LKG stays on
// sonnet-4-5 — the proven-stable tier.
export const ANTHROPIC_TOP_FALLBACK = process.env.ANTHROPIC_TOP_FALLBACK_MODEL || 'claude-sonnet-4-5-20250929';
export const ANTHROPIC_TOP_FALLBACK_LKG = process.env.ANTHROPIC_TOP_FALLBACK_LKG_MODEL || 'claude-sonnet-4-5-20250929';

// ── OpenRouter ──────────────────────────────────────────────────────────────
// Top = x-ai/grok-4-fast (the provider's premium tier in the existing chain).
// LKG = mistralai/mistral-large (its standard tier).
export const OPENROUTER_TOP_FALLBACK = process.env.OPENROUTER_TOP_FALLBACK_MODEL || 'x-ai/grok-4-fast';
export const OPENROUTER_TOP_FALLBACK_LKG = process.env.OPENROUTER_TOP_FALLBACK_LKG_MODEL || 'mistralai/mistral-large';

// ── Ollama (self-hosted) ────────────────────────────────────────────────────
// Top = codellama (its standard tier); LKG = mistral. Only relevant when
// OLLAMA_API_URL is configured.
export const OLLAMA_TOP_FALLBACK = process.env.OLLAMA_TOP_FALLBACK_MODEL || 'codellama';
export const OLLAMA_TOP_FALLBACK_LKG = process.env.OLLAMA_TOP_FALLBACK_LKG_MODEL || 'mistral';

/**
 * Single source of truth: provider name → top fallback spec. Providers NOT in
 * this map (ffpma-finetuned, abacus, self-hosted) have no documented top tier;
 * the fallback service falls back to the highest tier already in their model
 * list for those.
 */
export const PROVIDER_TOP_FALLBACK: Record<string, TopFallbackSpec> = {
  gemini: { model: GEMINI_TOP_FALLBACK, lastKnownGood: GEMINI_TOP_FALLBACK_LKG },
  openai: { model: OPENAI_TOP_FALLBACK, lastKnownGood: OPENAI_TOP_FALLBACK_LKG },
  claude: { model: ANTHROPIC_TOP_FALLBACK, lastKnownGood: ANTHROPIC_TOP_FALLBACK_LKG },
  openrouter: { model: OPENROUTER_TOP_FALLBACK, lastKnownGood: OPENROUTER_TOP_FALLBACK_LKG },
  ollama: { model: OLLAMA_TOP_FALLBACK, lastKnownGood: OLLAMA_TOP_FALLBACK_LKG },
};

/**
 * Runtime-resolved top model per provider. Starts empty; the boot self-test
 * (verifyTopFallbackModels) writes the verified live model — either the
 * configured top or, if that failed its probe, the documented last-known-good.
 * Until verification runs, getResolvedTopFallbackModel falls back to the
 * configured top from PROVIDER_TOP_FALLBACK.
 */
const resolvedTopModel: Record<string, string> = {};

/** Record the verified top model for a provider (called by the boot self-test). */
export function setResolvedTopFallbackModel(provider: string, model: string): void {
  resolvedTopModel[provider] = model;
}

/**
 * The model a fallback (non-primary) provider should ENTER at. Returns the
 * boot-verified model if available, else the configured top from
 * PROVIDER_TOP_FALLBACK, else undefined (caller picks the highest tier in the
 * provider's own model list).
 */
export function getResolvedTopFallbackModel(provider: string): string | undefined {
  return resolvedTopModel[provider] ?? PROVIDER_TOP_FALLBACK[provider]?.model;
}

/** Reset resolved state — test hook. */
export function resetResolvedTopFallbackModels(): void {
  for (const k of Object.keys(resolvedTopModel)) delete resolvedTopModel[k];
}
