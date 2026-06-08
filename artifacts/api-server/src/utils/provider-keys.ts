// HUGGINGFACE_TOKEN is the canonical secret name (per operator). Older code
// reads HUGGINGFACE_API_KEY directly via process.env, so we mirror TOKEN
// onto API_KEY at boot. TOKEN wins over a stale API_KEY because the
// previous "Allio Models" API_KEY expired and was shadowing the fresh token.
{
  const tok = process.env.HUGGINGFACE_TOKEN || process.env.HF_TOKEN;
  if (tok) process.env.HUGGINGFACE_API_KEY = tok;
}

/**
 * Single source of truth for resolving AI-provider API keys from the
 * environment. Every service in the agent network MUST go through these
 * helpers instead of reading process.env directly.
 *
 * Two reasons:
 *   1. Old/dead keys get silently shadowed otherwise. We had two Google
 *      AI Studio keys saved as `GEMINI_API_KEY` (working) and
 *      `GOOGLE_GEMINI_API_KEY` (expired); some code paths preferred the
 *      dead one and silently fell through the chain to a paid fallback.
 *   2. OpenAI service-account keys (sk-svcac…) cannot hit the public
 *      chat/completions endpoints. Treating them as "configured" makes
 *      every call 401 with no signal.
 *
 * Resolution rules:
 *   - Gemini : GEMINI_API_KEY -> AI_INTEGRATIONS_GEMINI_API_KEY
 *   - OpenAI : REAL_OPENAI_API_KEY -> OPENAI_API_KEY (only if NOT sk-svcac)
 *              -> AI_INTEGRATIONS_OPENAI_API_KEY
 *   - Claude : ANTHROPIC_API_KEY -> AI_INTEGRATIONS_ANTHROPIC_API_KEY
 *
 * `GOOGLE_GEMINI_API_KEY` is intentionally NOT consulted anywhere in
 * production code as of task #339. It was the expired/legacy secret name
 * and reading it caused silent half-broken behavior. Operators should
 * delete that secret from the Replit secret store.
 */

export function resolveGeminiKey(): string | undefined {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.AI_INTEGRATIONS_GEMINI_API_KEY ||
    undefined
  );
}

export function hasGeminiKey(): boolean {
  return !!resolveGeminiKey();
}

export function resolveOpenAIKey(): string | undefined {
  const real = process.env.REAL_OPENAI_API_KEY;
  if (real && !real.startsWith('sk-svcac')) return real;
  const legacy = process.env.OPENAI_API_KEY;
  if (legacy && !legacy.startsWith('sk-svcac')) return legacy;
  return process.env.AI_INTEGRATIONS_OPENAI_API_KEY || undefined;
}

export function hasOpenAIKey(): boolean {
  return !!resolveOpenAIKey();
}

export function resolveAnthropicKey(): string | undefined {
  return (
    process.env.ANTHROPIC_API_KEY ||
    process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ||
    undefined
  );
}

export function hasAnthropicKey(): boolean {
  return !!resolveAnthropicKey();
}

export function hasOpenRouterKey(): boolean {
  return !!process.env.OPENROUTER_API_KEY;
}

export function resolveHuggingFaceKey(): string | undefined {
  return process.env.HUGGINGFACE_API_KEY || process.env.HUGGINGFACE_TOKEN || process.env.HF_TOKEN;
}

export function hasHuggingFaceKey(): boolean {
  return !!resolveHuggingFaceKey();
}

export function hasAbacusKey(): boolean {
  return !!process.env.ABACUSAI_API_KEY;
}
