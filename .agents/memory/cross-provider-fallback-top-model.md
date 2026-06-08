---
name: Cross-provider fallback enters at top model
description: Why the AI fallback chain uses each fallback provider's top model (not economy), and where the top model is defined/verified.
---

# Cross-provider fallback uses the top model, not economy

When an agent's PRIMARY provider fails and the central fallback chain
(`ai-fallback.ts`) moves to a DIFFERENT provider, that provider enters at its
**top** model — not its cheapest (economy) tier. The loop index marks the
boundary: `i===0` / `provIdx===0` / `pi===0` is the agent's primary (keep its
assigned model + startTier); any higher index is a cross-provider fallback and
uses the top model.

**Why:** top-tier models are generally more accurate and hallucinate less, and
the multi-hop economy→standard→premium escalation it replaced was slower and
no cheaper in practice. Primary assignments, provider ORDER, and primary
economy tiers are deliberately unchanged.

**How to apply:**
- Single source of truth for top models + last-known-good per provider:
  `artifacts/api-server/src/utils/fallback-top-models.ts` (all env-overridable,
  e.g. `OPENAI_TOP_FALLBACK_MODEL`). Bump a provider's top there.
- Boot verification: `agent-self-test.ts::verifyTopFallbackModels()` probes
  each top model live, downgrades to the documented LKG on failure, never
  selects a retired model. It MUST stay OFF the `/agents/health` smoke path
  (`runProviderProbes`) — it's called from `sentinel-orchestrator.initialize()`
  in PARALLEL with the per-agent self-tests so it adds no boot wall-clock.
- The retired set lives in `sentinel-orchestrator.ts` and is passed INTO the
  verifier as a param to avoid an import cycle.

## Gotcha: smoke-boot runs the full vitest suite
`api-server:smoke-boot` runs `vitest run` (the whole suite), not just a boot
check. `scout-notify-integration.test.ts` fails on dev-DB enum drift
(`sentinel_notification_type` missing `industry_intel`/`daily_digest`) — a
pre-existing environment issue unrelated to most code changes.
