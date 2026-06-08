/**
 * Centralized Gemini model identifiers for the FFPMA agent network.
 *
 * Why this file exists: model strings used to be hard-coded across ~10
 * service files. When Google rotated model names or we needed to bump
 * versions, the upgrade was an error-prone sweep that left stragglers
 * behind. Now everything imports from here, and we bump versions in one
 * place. Each constant is also env-overridable so an operator can roll
 * back or pin a specific build without redeploying.
 *
 * Default tier as of 2026-05-29 (Task #459 agent model optimization —
 * every ID below re-verified live against the production GEMINI_API_KEY):
 *   - Flash      = gemini-2.5-flash               (everyday chat/reasoning, stable, non-thinking)
 *   - Pro        = gemini-2.5-pro                 (deep reasoning; 3.5-pro rolls out June 2026)
 *   - Flash Lite = gemini-2.5-flash-lite          (high-volume routing/scan/score — cheapest stable tier)
 *   - Image      = nano-banana-pro-preview        (PIXEL/PEXEL design generation, Google flagship)
 *
 * Task #459 live verification (2026-05-29, generateContent on our key):
 *   gemini-2.5-flash OK · gemini-2.5-flash-lite OK · gemini-2.5-pro served ·
 *   nano-banana-pro-preview OK (image) · gemini-3-pro-image-preview OK (image).
 *   DEPRECATED / removed from rotation: gemini-2.0-flash (404 "no longer
 *   available"), gemini-2.0-flash-preview-image-generation (404).
 *
 * Why Flash Lite moved off gemini-3.5-flash (Task #459): gemini-3.5-flash is
 * Google's thinking-on-by-default flagship. It was already rolled back off
 * the GEMINI_FLASH tier on 2026-05-21 for 503 instability + thinking-token
 * burn, but GEMINI_FLASH_LITE was left pointing at it — the wrong cost/latency
 * profile for high-volume scan/score work (SCOUT, commitment-extractor).
 * gemini-2.5-flash-lite is the purpose-built cheap/fast tier, has no
 * thinking-mode budget burn, and verified stable on our key.
 *
 * Every constant is env-overridable (GEMINI_*_MODEL) for rollback without a
 * redeploy. gemini-3.5-flash callers (if re-enabled via env) still get
 * thinkingBudget=0 applied automatically in ai-fallback.ts / agent-self-test.ts.
 */

// 2026-05-21: gemini-3.5-flash started returning 503 UNAVAILABLE in
// production (TERRA + 10 other flash-tier agents flipped offline within
// 90s). Rolled back to gemini-2.5-flash, which the boot self-test and the
// Task #459 live probe both confirm is stable. Override with
// GEMINI_FLASH_MODEL=gemini-3.5-flash to retry once Google's outage clears.
export const GEMINI_FLASH =
  process.env.GEMINI_FLASH_MODEL || 'gemini-2.5-flash';

// Pro tier = gemini-3.1-pro-preview as of 2026-06-02. This was previously
// pinned to gemini-2.5-pro because gemini-3.1-pro-preview returned empty text
// (#339, ATLAS+10 deep-reasoning agents tripped model_down). A live re-probe on
// 2026-06-02 — via the exact callGemini path on the direct GEMINI_API_KEY —
// confirmed it now returns clean text; the old empty-text failure was specific
// to the AI Integrations proxy path, NOT the direct key. So keep the Pro tier
// on the direct key (see provider-keys.resolveGeminiKey, which prefers it).
//   - gemini-3-pro-preview was rejected: 404 "no longer available" (dead).
//   - gemini-pro-latest works but is a floating alias; we want a pinned version.
// IMPORTANT: these Pro models ONLY work in thinking mode — calling them with
// thinkingConfig.thinkingBudget=0 returns HTTP 400. callGemini/self-test only
// apply budget=0 to gemini-3.5*, so the Pro tier is safe; do not extend that
// branch to the Pro tier.
// Override with GEMINI_PRO_MODEL=gemini-2.5-pro to roll back without a redeploy.
// The member-facing chat/reasoning agents (DIANE, PETE, SAM, PAT, MAX-MINERAL,
// ALLIO-SUPPORT, CHIRO, AURORA, RESONANCE, SYNTHESIS, TERRA, MICROBIA, ENTHEOS)
// are assigned GEMINI_PRO directly in AGENT_MODEL_ASSIGNMENTS; it's also the
// Gemini standard fallback tier.
export const GEMINI_PRO =
  process.env.GEMINI_PRO_MODEL || 'gemini-3.1-pro-preview';

// Task #459 (2026-05-29): was 'gemini-3.5-flash' — the thinking-heavy
// flagship, wrong tier for high-volume work and already pulled off
// GEMINI_FLASH for instability. Moved to gemini-2.5-flash-lite, the
// cheapest stable non-thinking tier (verified live).
export const GEMINI_FLASH_LITE =
  process.env.GEMINI_FLASH_LITE_MODEL || 'gemini-2.5-flash-lite';

// Omni Flash — gemini-3.5-flash, Google's thinking-on-by-default flagship.
// Reserved for the high-throughput background MONITORING layer (SENTINEL/
// Overwatch + the OPENCLAW bridge the VPS poller drives): boot-time provider
// probes, agent self-tests, and 5s event polling, where a fast/cheap/high-
// concurrency model is the right fit. Thinking is force-disabled for this
// family (thinkingBudget=0 is applied automatically to gemini-3.5* in
// ai-fallback.ts and agent-self-test.ts), so it avoids the thought-token burn
// that pulled gemini-3.5-flash off GEMINI_FLASH (member chat) and
// GEMINI_FLASH_LITE (high-volume scan/score). Future option once it
// stabilizes: gemini-3.1-flash-lite.
// Override with GEMINI_OMNI_FLASH_MODEL to pin/roll back without a redeploy.
export const GEMINI_OMNI_FLASH =
  process.env.GEMINI_OMNI_FLASH_MODEL || 'gemini-3.5-flash';

export const GEMINI_IMAGE =
  process.env.GEMINI_IMAGE_MODEL || 'nano-banana-pro-preview';

// ── Imagen 4 text-to-image tier (Marketing brand image generation) ──────────
// These are TRUE Imagen models: they answer the `:predict` / SDK
// `ai.models.generateImages()` endpoint and return a base64 image under
// predictions[0].bytesBase64Encoded — they do NOT support `:generateContent`
// (verified live 2026-06-02: generateContent on imagen-4.0-generate-001 → 404,
// :predict → 200 with a ~1.9MB PNG). pixel-image-agent and the boot self-test
// branch on /^imagen/i to pick the right endpoint.
//
// IMPORTANT — bare slugs only. The direct GEMINI_API_KEY path
// (generativelanguage.googleapis.com) 404s on the `google/`-prefixed,
// OpenRouter-style IDs (e.g. `google/imagen-4.0-generate-001` → 404). Keep the
// `google/` prefix OUT of these constants; getGemini() uses the direct SDK
// whenever GEMINI_API_KEY is set. Env-overridable for rollback.
export const GEMINI_IMAGEN =
  process.env.GEMINI_IMAGEN_MODEL || 'imagen-4.0-generate-001';
export const GEMINI_IMAGEN_ULTRA =
  process.env.GEMINI_IMAGEN_ULTRA_MODEL || 'imagen-4.0-ultra-generate-001';
export const GEMINI_IMAGEN_FAST =
  process.env.GEMINI_IMAGEN_FAST_MODEL || 'imagen-4.0-fast-generate-001';

// ── Veo 3.1 cinematic video tier (PRISM render tool) ────────────────────────
// Veo answers the `:predictLongRunning` / SDK `ai.models.generateVideos()`
// endpoint and returns a long-running operation that must be polled with
// `ai.operations.getVideosOperation()` before the MP4 can be downloaded
// (verified live 2026-06-02: veo-3.1-generate-preview:predictLongRunning → 200).
// Same bare-slug rule as Imagen above. See services/gemini-video.ts.
export const GEMINI_VIDEO =
  process.env.GEMINI_VIDEO_MODEL || 'veo-3.1-generate-preview';
export const GEMINI_VIDEO_FAST =
  process.env.GEMINI_VIDEO_FAST_MODEL || 'veo-3.1-fast-generate-preview';

/** Last-known-stable fallbacks. Used by the boot self-test if the primary model rejects a probe. */
// Task #459: was 'gemini-3.1-flash-lite' (preview family); aligned to the
// 2.5 stable family that GEMINI_FLASH now uses. Verified live 2026-05-29.
export const GEMINI_FLASH_FALLBACK = 'gemini-2.5-flash-lite';
export const GEMINI_PRO_FALLBACK = 'gemini-2.5-pro';
export const GEMINI_IMAGE_FALLBACK = 'gemini-3-pro-image-preview';
