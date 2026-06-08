---
name: Image-generation agent self-test must be liveness-only
description: Why boot/self-test probes for image-generation models (Imagen/nano-banana) must not generate an image per boot
---

# Image-generation per-agent self-test = liveness, not generation

Image-generation models (Imagen 4 `:predict`, `nano-banana*`, `*-image-*`)
have **no cheap liveness endpoint** — `models.get` and `models.list` both
return 400 for them (verified 2026-06-02). The only way to truly exercise
them is a full generation, which takes **15–30s each** (and the old probe
then ran a second fallback generation on failure → up to ~90s per agent).

**Why this matters:** running that per-agent on every boot self-test (e.g.
PIXEL + PEXEL on Imagen) pushes the boot self-test past the
`/api/sentinel/agents/health` smoke window (GET timeout 45s). The boot
cache stays cold, the smoke's GET then re-runs the slow generations itself
and times out → `agents/health timed out` → post-merge fails → the whole
merge queue is blocked.

**Rule:** the per-agent self-test for image-gen models must be
liveness-by-provider, not a real generation. We only reach the per-agent
branch when the Gemini provider probe is already live+usable, so mark the
agent live on that basis (mirrors the huggingface specialty-router
handling, which is also liveness-by-provider). Real end-to-end generation
is verified out-of-band by `scripts/smoke-marketing-visuals.ts` and at
runtime — NOT in the boot self-test.

**How to apply:** if a future task adds video/audio/image generation
agents, route their self-test through provider liveness, never a per-boot
invocation of the expensive generation endpoint. Same applies to any probe
that runs inside `orchestrator.initialize()` / `runAgentSelfTests`.
