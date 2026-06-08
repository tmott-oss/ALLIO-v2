---
name: ALLIO agent runtime model assignment & override neutralization
description: How an agent's live LLM model is resolved at runtime, why stale DB overrides must be neutralized in code (not by deleting dev rows), and how to keep the dashboard model equal to the answering model.
---

# ALLIO agent runtime model assignment

## Where the live model comes from
- `AGENT_MODEL_ASSIGNMENTS` in `artifacts/api-server/src/services/sentinel-orchestrator.ts`
  is the static source of each agent's `{provider, model, specialty}`.
- `resolveAgentModelConfig(agentId)` returns the effective config and is what both the
  dashboard display and the answering paths should call.
- `hydrateAgentModelOverrides()` layers runtime overrides from the
  `agent_upgrade_history` table ON TOP of the static map. An override row can silently
  shadow the static assignment at runtime.

## Neutralize stale overrides in code, not by editing dev DB rows
**Rule:** when an override points to a retired/broken model, neutralize it with a code
guard (a `RETIRED_OVERRIDE_MODELS` set checked inside `hydrateAgentModelOverrides`), not
by deleting rows from the dev database.
**Why:** dev DB edits do NOT reach production — prod has its own `agent_upgrade_history`.
Deleting dev rows causes dev/prod divergence and the stale override resurfaces in prod.
A code guard ships with the deploy and fixes both environments deterministically. (Same
class of bug as the self-healing agent-registry seed: data-only fixes don't propagate.)
**How to apply:** the retired-model check must run AFTER `seen.add(key)` in the hydrate
loop, so the latest (stale) override row still suppresses older history rows for that
agent — otherwise hydrate would fall through to an even older override instead of the
static assignment. Goal: static Pro assignment wins.

## Two distinct override-neutralization guards (don't conflate)
There are TWO code guards in `hydrateAgentModelOverrides`, triggered differently:
- `RETIRED_OVERRIDE_MODELS` (keyed on `toModel`): ignore any override whose target
  model is retired/unstable (e.g. the 2026-05-21 member-chat rows pinning
  gemini-3.5-flash). Falls back to static. Don't add a live model here — it'd break
  every legit agent using it.
- `STATIC_PINNED_AGENTS` (keyed on agentId, e.g. SENTINEL/OPENCLAW): ignore ALL
  overrides for that agent so its static assignment always wins. Use this when the
  stale override's `toModel` is itself a live model (the 2026-05-21 rows flip
  SENTINEL/OPENCLAW to claude-sonnet-4-5, which can't go in RETIRED_OVERRIDE_MODELS).
**Why:** the background monitoring layer (SENTINEL/Overwatch + OPENCLAW bridge) is
pinned to Omni Flash `gemini-3.5-flash` (provider enum is `gemini`, NOT `google` —
there is no `google` provider; using it breaks dispatch). The 5s-poll/probe layer
wants a fast/cheap model; gemini-3.5* auto-gets thinkingBudget=0 in ai-fallback.ts
+ agent-self-test.ts so it dodges the thought-token burn that pulled it off the
GEMINI_FLASH/FLASH_LITE tiers.
**How to apply:** both checks must run AFTER `seen.add(key)` so the latest stale row
still suppresses older history rows. New model IDs live in `utils/gemini-models.ts`
(env-overridable), e.g. `GEMINI_OMNI_FLASH`.

## Dashboard model must equal answering model
Member-facing chat answering paths must route through `resolveAgentModelConfig` so the
model shown on the dashboard is the model that actually answers:
- `core-agents.ts` `agentChat` — route Gemini-assigned agents via `callWithFallback`
  with `preferredProvider`/`preferredModel` from the resolved config.
- `support-agents.ts` chat stream — map the support slug to a registry `agentId`
  (`SUPPORT_AGENT_IDS`), resolve config, and stream via `callWithFallbackStreaming`.
  Historically this path hardcoded a model (e.g. `gpt-4.1`), diverging from the
  dashboard; do not reintroduce hardcoded model IDs here.

## Streaming consumption gotcha
`callWithFallbackStreaming` returns different stream shapes per provider:
`openai` (async iterable of chunks), `claude` (async iterable of events), and a raw
byte SSE `ReadableStream` for gemini/openrouter/abacus. When consuming the byte SSE
branch, buffer across reads and keep the trailing partial line until the next read
(flush on stream end) — splitting each chunk independently drops SSE frames fragmented
mid-line by the network, silently losing response tokens.
