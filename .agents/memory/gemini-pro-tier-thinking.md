---
name: Gemini Pro tier is thinking-mandatory
description: Why GEMINI_PRO models reject thinkingBudget=0 and need a generous probe token cap; #339 was proxy-specific
---

# Gemini Pro tier (gemini-2.5-pro, gemini-3.x-pro) is thinking-MANDATORY

The "Pro" reasoning models on our Gemini key — `gemini-2.5-pro` and
`gemini-3.1-pro-preview` — only work in thinking mode.

**Rule 1 — never send `thinkingConfig.thinkingBudget: 0` to the Pro tier.**
It returns HTTP 400 `"Budget 0 is invalid. This model only works in thinking mode."`
Only `gemini-3.5*` accepts budget=0. The `callGemini` (ai-fallback.ts) and the
boot self-test (agent-self-test.ts) budget=0 branches are deliberately gated on
`/^gemini-3\.5/` for this reason — do not widen them to the Pro tier.

**Rule 2 — probes/calls to the Pro tier need a generous output-token cap.**
These models burn ~100–180 thought tokens even for a one-word reply *before*
emitting any text. A tiny `maxOutputTokens` cap (the self-test used 32) is
consumed entirely by thinking → `finishReason: MAX_TOKENS`, zero text → the
agent is falsely marked offline. This affected `gemini-2.5-pro` too, not just
the 3.x bump. The self-test text probe now uses `maxOutputTokens: 512`, which
clears thinking + answer with headroom (thinking finishes naturally at `STOP`
well under the cap). **Why:** verified live 2026-06-02 — caps of 256/512/1024 all
returned "OK"; cap 32 returned empty.

**Rule 3 — the #339 empty-text failure was proxy-specific.**
`gemini-3.1-pro-preview` was denylisted (RETIRED_OVERRIDE_MODELS) and the Pro
tier pinned to 2.5-pro because 3.1-pro-preview "returned empty text". A 2026-06-02
re-probe via the exact `callGemini` path on the **direct** `GEMINI_API_KEY`
returned clean text. The empty-text failure was specific to the **AI Integrations
proxy** path (`AI_INTEGRATIONS_GEMINI_BASE_URL`), not the direct key.
`resolveGeminiKey` prefers the direct key, so keep the Pro tier off the proxy.
**How to apply:** if the app ever falls back to the AI Integrations proxy for
Gemini, re-validate the Pro tier before trusting it.

**Dead model:** `gemini-3-pro-preview` returns 404 "no longer available" on our
key (2026-06-02). `gemini-pro-latest` works but is a floating alias.
