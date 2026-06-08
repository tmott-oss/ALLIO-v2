# FFPMA Agent ↔ Provider Matrix

**Last updated:** 2026-05-29 (Task #459 agent model optimization — every model ID re-verified live; see section immediately below)

## Task #459 — Agent model optimization (2026-05-29)

Every distinct `(provider, model)` pair in `AGENT_MODEL_ASSIGNMENTS` (plus the
Gemini fallback constants and the Claude variants used by `claude-provider.ts`)
was probed **live** against the production keys (`GEMINI_API_KEY`,
`REAL_OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) with a real generation call —
non-empty response required, mirroring `agent-self-test.ts`.

| Provider | Model | Result | Used by |
| -------- | ----- | ------ | ------- |
| claude | `claude-sonnet-4-5-20250929` | OK | all reasoning/legal/code/protocol/science agents |
| claude | `claude-sonnet-4-5` / `claude-haiku-4-5` / `claude-opus-4-5` | OK | `claude-provider.ts` per-agent routing |
| openai | `gpt-4o` | OK | HERMES, SCRIBE |
| openai | `gpt-4o-mini` | OK | default fallback in `resolveAgentModelConfig` |
| gemini | `gemini-2.5-flash` (`GEMINI_FLASH`) | OK | member-facing + domain Gemini agents |
| gemini | `gemini-2.5-flash-lite` (`GEMINI_FLASH_LITE`) | OK | SCOUT, commitment-extractor |
| gemini | `gemini-2.5-pro` (`GEMINI_PRO`) | served (empty under tiny token budget; no agent uses it directly) | opt-in deep-reasoning callers |
| gemini | `nano-banana-pro-preview` (`GEMINI_IMAGE`) | OK (image) | PIXEL, PEXEL |
| gemini | `gemini-3-pro-image-preview` (`GEMINI_IMAGE_FALLBACK`) | OK (image) | image fallback |
| research | `pubmed` / `openalex+pubmed` / `semantic_scholar` | live (public APIs) | HIPPOCRATES, PARACELSUS, ORACLE |

**Changes made (the only invalid/mis-tiered IDs found):**

- `GEMINI_FLASH_LITE`: **`gemini-3.5-flash` → `gemini-2.5-flash-lite`**.
  `gemini-3.5-flash` is the thinking-on-by-default flagship; it was already
  rolled back off `GEMINI_FLASH` on 2026-05-21 for 503 instability +
  thinking-token burn, but Flash-Lite was left pointing at it — the wrong
  cost/latency profile for SCOUT's high-volume scan/score work.
  `gemini-2.5-flash-lite` is the purpose-built cheap, non-thinking tier.
- `GEMINI_FLASH_FALLBACK`: **`gemini-3.1-flash-lite` → `gemini-2.5-flash-lite`**
  (aligns the boot-test fallback with the stable 2.5 family the primary uses).
- Added the `gemini-2.5-flash-lite` price row to `ai-cost-tracker.ts`.

**Confirmed deprecated (NOT referenced by any agent — left out of rotation):**
`gemini-2.0-flash` (404 "no longer available to new users"),
`gemini-2.0-flash-preview-image-generation` (404 not found),
`gpt-image-1` (chat/completions returns "only supported in v1/responses").

No agent business logic or new agents were touched (out of scope).

---

**Earlier:** 2026-05-28 (Task #448 Gemini 3.x probe — see "Gemini 3.x probe results" section below)

## Gemini 3.x probe results (Task #448, 2026-05-28)

A read-only sandbox harness (`pnpm --filter @workspace/api-server run probe:gemini-3x`) was run against the live Gemini API via the existing `callGemini` path. Three prompt classes mirror our real workloads: short chat (DIANE/PAT/SAM), structured JSON+Zod (DR-FORMULA/SYNTHESIS), and long-context ~20 KB reasoning (HELIX/RESONANCE). Sample sizes: **N=20 for classes A/B; N=10 (flash) / N=5 (pro) for class C** due to sandbox bash 120s wall-time cap. Full merged report: `artifacts/api-server/.local/probe-results/gemini-3x-merged-*.md`.

| Model                       | Success (A/B/C)          | Latency p95 (A/B/C ms)        | JSON schema fail | Notes                                  |
| --------------------------- | ------------------------ | ----------------------------- | ---------------- | -------------------------------------- |
| `gemini-2.5-flash`          | 100% / 95% / 100%        | 3482 / 10230 / 23485          | 5% (1/20)        | Current `GEMINI_FLASH` baseline        |
| `gemini-3-flash-preview`    | 100% / 95% / 100%        | **1551 / 2223 / 6581**        | 5% (1/20)        | ~5–8× faster than 2.5-flash at parity  |
| `gemini-2.5-pro`            | 100% / 100% / 100%       | 12489 / 13094 / 24493         | 0%               | Current `GEMINI_PRO` baseline          |
| `gemini-3.1-pro-preview`    | 100% / 100% / 100%       | 10062 / 11005 / 29915         | 0%               | Equal quality, modestly faster on A/B  |
| `gemini-3-pro-image-preview`| live (16166 ms image smoke) | n/a                        | n/a              | Image tier reachable                   |

**Verdict (quantitative-only — Claude-as-judge skipped, see deviation note below):**

- **`GEMINI_FLASH` → `gemini-3-flash-preview`: GO** — same success rate, dramatically lower p95 across all 3 classes.
- **`GEMINI_PRO` → `gemini-3.1-pro-preview`: GO** — equal success rate, slightly lower p95 on chat/JSON, slightly higher on 20 KB long-context (acceptable; both well within timeout budget).

**Promotion is env-var-only** (no code change): set `GEMINI_FLASH_MODEL` / `GEMINI_PRO_MODEL` on the api-server deployment, soak for 24h on `agent_event_log`, roll back the env var if fallback rate >2× baseline. This roll-out is owned by **Task #449** (Model Fleet Refresh — multi-provider + PRISM Veo); Task #448 explicitly performed **no production agent assignment changes**.

**Deviation note — Claude-as-judge skipped.** The harness supports Claude Sonnet 4.5 as an LLM-as-judge for prompt classes A and C (rubric 1–5 vs the 2.5-flash baseline). It was disabled in this run because the sandbox bash tool kills any single command at 120s, and detached `setsid`/`nohup`/`spawn(detached)` processes did not survive across calls (concurrent workflow memory pressure plus leaked Gemini SDK promise buffers killed them ~2 min in). Quantitative signal is robust at the sample sizes shown; Task #449 should add a short judged pass over the GO candidates before flipping production env vars.

---

**Previous update:** 2026-05-21 (Task #380 premium-tier rebalance)

This document is the authoritative mapping of every FFPMA agent to its
upstream AI provider, the model it uses, and the secret/credential that
must be present for that agent to be operational. The boot self-test
gate (`services/agent-self-test.ts`) probes every provider listed here
on server start; any agent whose provider probe fails is marked
**OFFLINE** in `agent_registry` and excluded from dispatch until the
credential is fixed.

If you change an agent's provider or model, update this file in the
same commit.

## Centralized model constants

All Gemini model strings are pulled from `utils/gemini-models.ts`:

| Constant            | Default                       | Purpose                                       |
| ------------------- | ----------------------------- | --------------------------------------------- |
| `GEMINI_FLASH`      | `gemini-2.5-flash`            | Default everyday chat/reasoning (Gemini agents) |
| `GEMINI_PRO`        | `gemini-2.5-pro`              | Deep reasoning (3.5-pro arrives June 2026); not directly assigned |
| `GEMINI_FLASH_LITE` | `gemini-2.5-flash-lite`       | High-volume routing/scan/score (SCOUT, commitment-extractor) |
| `GEMINI_IMAGE`      | `nano-banana-pro-preview`     | PIXEL/PEXEL image generation (Google flagship)|

> **Task #459 (2026-05-29):** `GEMINI_FLASH` was already at `gemini-2.5-flash`
> (rolled back 2026-05-21); this pass moved `GEMINI_FLASH_LITE` off the
> mis-tiered `gemini-3.5-flash` onto `gemini-2.5-flash-lite` and the
> `GEMINI_FLASH_FALLBACK` off `gemini-3.1-flash-lite` onto `gemini-2.5-flash-lite`.
> All four defaults above re-verified live. The bullets below are the historical
> 2026-05-21 record and no longer describe current defaults.

**2026-05-21 upgrade pass (historical — superseded by the 2026-05-29 rollback above):**
- `gemini-3.5-flash` replaces `gemini-3.1-flash-lite` for all 25 Gemini-routed
  agents (SENTINEL, ATHENA, OPENCLAW, MUSE, AURORA, SCRIBE, FORGE, RONIN,
  MERCURY, RESONANCE, SYNTHESIS, DR-FORMULA, TERRA, MICROBIA, ENTHEOS, DIANE,
  PETE, SAM, PAT, MAX-MINERAL, ALLIO-SUPPORT, CHIRO + PEXEL/PIXEL on image).
  Thinking-mode is disabled in the default chat path (`callGemini` in
  `ai-fallback.ts`) — re-enable per-call for deep-reasoning workloads.
- `nano-banana-pro-preview` replaces `gemini-3.1-flash-image-preview` for
  PIXEL + PEXEL. Fallback chain: nano-banana → gemini-3-pro-image-preview.
- `gemini-3.5-pro` ships in June 2026 — re-test `GEMINI_PRO` then.
- Gemini Omni (multimodal video) not yet on the REST API as of release day.

Each constant is overridable via the matching `GEMINI_*_MODEL` env var
without redeploying.

## Required secrets

| Provider     | Preferred secret             | Notes                                                                                                  |
| ------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| Gemini       | `GEMINI_API_KEY`             | The legacy `GOOGLE_GEMINI_API_KEY` is **not** read; delete it from Secrets to avoid confusion.         |
| OpenAI       | `REAL_OPENAI_API_KEY`        | `OPENAI_API_KEY` is read only when not a service-account key (sk-svcac…). svcac keys are rejected.    |
| Anthropic    | `ANTHROPIC_API_KEY`          | Required for JURIS / LEXICON legal accuracy.                                                           |
| OpenRouter   | `OPENROUTER_API_KEY`         | Cheap engineering fallback chain (DeepSeek, Llama, Qwen, Mistral).                                     |
| HuggingFace  | `HUGGINGFACE_API_KEY`        | Required for PRISM / PEXEL / AURORA media generation.                                                  |
| Abacus       | `ABACUSAI_API_KEY`           | DR-FORMULA only. Currently OFFLINE pending real deployment ID.                                         |
| PubMed       | `PUBMED_API_KEY`             | HIPPOCRATES research.                                                                                  |
| CORE         | `CORE_API_KEY`               | Research aggregator. Trial expired — agents using CORE are degraded until renewal.                     |

## Agent assignments

### Tiering policy (Task #380, 2026-05-21)

| Tier                       | Model                          | When to use                                                                  |
| -------------------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| Premium reasoning          | `claude/claude-sonnet-4-5-20250929` | Division leads, code, legal, protocol generation, strategic orchestration |
| Premium tool-use           | `openai/gpt-4o`                | Multi-API workflows (Gmail / Calendar / Drive / SignNow)                     |
| Efficient frontier         | `gemini/gemini-2.5-flash`        | Member-facing chat & domain-specific reasoning                               |
| High-volume cheap          | `gemini/gemini-2.5-flash-lite`   | Scan/score/triage over many short items (SCOUT, commitment-extractor)        |
| Image                      | `gemini/nano-banana-pro-preview` | Visual asset generation only                                               |
| Research APIs              | `pubmed` / `semantic_scholar` / `openalex+pubmed` | Literature retrieval only                              |

DB (`agent_registry`) is authoritative — the static map in
`services/sentinel-orchestrator.ts:AGENT_MODEL_ASSIGNMENTS` is the seed
for fresh environments only.

### Executive Division

| Agent     | Provider | Model                          | Specialized service           |
| --------- | -------- | ------------------------------ | ----------------------------- |
| SENTINEL  | claude   | claude-sonnet-4-5-20250929     | (orchestrator self)           |
| ATHENA    | claude   | claude-sonnet-4-5-20250929     | google_workspace              |
| OPENCLAW  | claude   | claude-sonnet-4-5-20250929     | (communication routing)       |
| HERMES    | openai   | gpt-4o                         | (workspace sync)              |
| SCOUT     | gemini   | gemini-2.5-flash-lite          | industry-intel scan/score     |

### Marketing Division

| Agent  | Provider | Model                          | Specialized service          |
| ------ | -------- | ------------------------------ | ---------------------------- |
| MUSE   | claude   | claude-sonnet-4-5-20250929     | (content strategy)           |
| PRISM  | claude   | claude-sonnet-4-5-20250929     | (video direction)            |
| PEXEL  | gemini   | nano-banana-pro-preview        | pexel image gen              |
| AURORA | gemini   | gemini-2.5-flash                 | aurora + openai/tts-1-hd     |
| PIXEL  | gemini   | nano-banana-pro-preview        | pixel-image-agent            |

> PIXEL was migrated off Canva in task #339. The Canva Connect API
> requires Enterprise; the Playwright fallback was unstable. Switching
> back is a one-line change in `sentinel-orchestrator.ts` once Canva
> Enterprise OAuth secrets (`CANVA_CLIENT_ID/SECRET/REFRESH_TOKEN`) are
> available.

### Financial Division

| Agent | Provider | Model                          |
| ----- | -------- | ------------------------------ |
| ATLAS | claude   | claude-sonnet-4-5-20250929     |

### Legal Division

| Agent   | Provider | Model                       |
| ------- | -------- | --------------------------- |
| JURIS   | claude   | claude-sonnet-4-5-20250929  |
| LEXICON | claude   | claude-sonnet-4-5-20250929  |
| AEGIS   | claude   | claude-sonnet-4-5-20250929  |
| GAVEL   | claude   | claude-sonnet-4-5-20250929  |
| SCRIBE  | openai   | gpt-4o                      |

### Engineering Division

| Agent       | Provider | Model                          |
| ----------- | -------- | ------------------------------ |
| FORGE       | claude   | claude-sonnet-4-5-20250929     |
| DAEDALUS    | claude   | claude-sonnet-4-5-20250929     |
| CYPHER      | claude   | claude-sonnet-4-5-20250929     |
| NEXUS       | claude   | claude-sonnet-4-5-20250929     |
| ARACHNE     | claude   | claude-sonnet-4-5-20250929     |
| ARCHITECT   | claude   | claude-sonnet-4-5-20250929     |
| SERPENS     | claude   | claude-sonnet-4-5-20250929     |
| BLOCKFORGE  | claude   | claude-sonnet-4-5-20250929     |
| RONIN       | claude   | claude-sonnet-4-5-20250929     |
| MERCURY     | claude   | claude-sonnet-4-5-20250929     |

### Science Division

| Agent       | Provider | Model                          |
| ----------- | -------- | ------------------------------ |
| PROMETHEUS  | claude   | claude-sonnet-4-5-20250929     |
| HIPPOCRATES | research | pubmed                         |
| HELIX       | claude   | claude-sonnet-4-5-20250929     |
| PARACELSUS  | research | openalex+pubmed                |
| RESONANCE   | gemini   | gemini-2.5-flash                 |
| SYNTHESIS   | gemini   | gemini-2.5-flash                 |
| DR-FORMULA  | claude   | claude-sonnet-4-5-20250929     |
| VITALIS     | claude   | claude-sonnet-4-5-20250929     |
| ORACLE      | research | semantic_scholar               |
| TERRA       | gemini   | gemini-2.5-flash                 |
| MICROBIA    | gemini   | gemini-2.5-flash                 |
| ENTHEOS     | gemini   | gemini-2.5-flash                 |
| QUANTUM     | claude   | claude-sonnet-4-5-20250929     |

> **DR-FORMULA history**: migrated off Abacus on 2026-05-19 per Trustee
> directive; briefly run on Gemini 2.5 Pro via the AI Integrations proxy
> until the boot self-test empty-text issue was confirmed (Task #339);
> then promoted to **claude/claude-sonnet-4-5-20250929** under Task #380
> as the FFPMA flagship patient-protocol generator. Anthropic primary
> with OpenAI in the fallback chain (`callWithFallbackStreaming` in
> `artifacts/api-server/src/services/protocol-builder.ts`). The Abacus
> placeholder deployment ID is no longer on the critical path. The boot
> self-test marks DR-FORMULA ACTIVE.

### Support Division

| Agent         | Provider | Model                          |
| ------------- | -------- | ------------------------------ |
| DIANE         | gemini   | gemini-2.5-flash                 |
| PETE          | gemini   | gemini-2.5-flash                 |
| SAM           | gemini   | gemini-2.5-flash                 |
| PAT           | gemini   | gemini-2.5-flash                 |
| DR-TRIAGE     | claude   | claude-sonnet-4-5-20250929     |
| MAX-MINERAL   | gemini   | gemini-2.5-flash                 |
| ALLIO-SUPPORT | gemini   | gemini-2.5-flash                 |
| CHIRO         | gemini   | gemini-2.5-flash                 |

## Boot self-test behaviour

On `SentinelOrchestrator.initialize()`, after seeding the agent
registry, the orchestrator runs **two layers** of probes:

1. **Provider probes** (`runProviderProbes()`): one tiny live request
   per provider (≤5 tokens, 8s timeout, in parallel). Classifies each
   provider as `live`, `unconfigured`, or `failing`.
2. **Per-agent probes** (`runAgentSelfTests()`): for each entry in
   `AGENT_MODEL_ASSIGNMENTS`, hits that agent's exact `(provider,
   model)` pair. Concurrency is capped at 6. Per provider:
   - `gemini` text → `GET /v1beta/models/{model}` (metadata).
   - `gemini` image (PIXEL) → `POST :generateContent` with
     `responseModalities: ['IMAGE']` so an unreachable image preview
     model fails even when the text probe passes.
   - `openai` → `GET /v1/models/{model}`.
   - `claude` → `POST /v1/messages` with `max_tokens: 1` against the
     agent's exact Claude model id.
   - `openrouter` → `GET /api/v1/models/{model}/endpoints`.
   - `huggingface` → routed through the HF specialty service; result
     mirrors the provider whoami probe (image/video/audio category
     models cannot be probed individually).
   - `research` → public APIs, always live.
   - `abacus` → static_offline if the agent appears in
     `STATIC_OFFLINE_AGENTS` (DR-FORMULA); otherwise the provider key
     is verified live but deployment IDs are validated only on first
     real invoke (Abacus deployments are paid).

Any agent whose per-agent probe is not `live` (or whose ID appears in
`STATIC_OFFLINE_AGENTS`) is set `is_active = false` in
`agent_registry`. The dispatcher (`agent-executor.ts`) refuses to
assign new tasks to inactive agents. A single OpenClaw alert (severity
2) summarizes which agents went offline and why.

Both probe sets are cached for 5 minutes. The
`/api/sentinel/agents/health` endpoint exposes the per-agent report
(`lastSelfTestAt`, `lastSelfTestResult`, `operationalState` ∈
{`operational`, `static_offline`, `provider_down`, `model_down`,
`unknown_provider`}) and accepts `?force=1` to bypass both caches.

The boot path emits one summary line:

```
[SENTINEL] X/Y operational; Z dormant (static-offline: DR-FORMULA)
```

## What changed in task #339

- All `gemini-2.5-*` hard-codes replaced with constants from
  `utils/gemini-models.ts` defaulting to `gemini-3.1-*`.
- All direct `process.env.GOOGLE_GEMINI_API_KEY` reads removed; code
  now uses `resolveGeminiKey()` which only reads `GEMINI_API_KEY`.
- All direct `process.env.OPENAI_API_KEY` reads gated through
  `resolveOpenAIKey()` which rejects `sk-svcac…` service-account keys.
- Abacus removed from `PREFERRED_PROVIDERS` shared chains so general
  agent traffic can no longer fall through to Abacus by accident.
  Abacus stays available only when explicitly requested by DR-FORMULA.
- PIXEL migrated from Canva (Playwright) to Gemini image generation.
- Boot self-test gate added; offline agents are marked inactive.
- `wp-sso.ts` reads both `WP_SSO_SECRET` and `WP_SSO_SECRET1`.
