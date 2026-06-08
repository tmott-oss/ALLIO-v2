---
name: Marketing visual models (Imagen 4 + Veo 3.1)
description: How the MUSE/PRISM/PIXEL/PEXEL visual models are wired through the Gemini integration, and the endpoint/slug traps.
---

# Marketing visual models — Imagen 4 image + Veo 3.1 video

The Marketing division's image/video generation runs through the **direct**
Gemini API (generativelanguage.googleapis.com), because the api-server has both
`GEMINI_API_KEY` and `AI_INTEGRATIONS_GEMINI_BASE_URL` set and getGemini()/the
@google/genai SDK prefer the direct key when present.

## Bare-slug rule (the #1 trap)
Model IDs must be **bare** — NO `google/` prefix. On the direct API,
`google/imagen-4.0-generate-001` → 404, `imagen-4.0-generate-001` → 200.
The OpenRouter-style `google/...` IDs only work on the proxy base URL, which
this server does not use while GEMINI_API_KEY is set. Keep the prefix out of the
constants in `utils/gemini-models.ts` (GEMINI_IMAGEN*, GEMINI_VIDEO*).

## Two different endpoints — don't cross them
- **Imagen 4** (`imagen-4.0-*`) answers `:predict` / SDK `models.generateImages`,
  returns base64 at `predictions[0].bytesBase64Encoded`. It **404s on
  `:generateContent`**.
- **Gemini image models** (`nano-banana-pro-preview`, `gemini-3-pro-image-preview`)
  answer `:generateContent` with `responseModalities:['IMAGE']`, returning inline
  base64 in candidate parts.
- **Veo 3.1** (`veo-3.1-generate-preview` / `-fast-`) answers
  `:predictLongRunning` / SDK `models.generateVideos`; you must poll
  `operations.getVideosOperation({operation})` until `done`, then pull the MP4
  with `files.download({file, downloadPath})`. Fast tier ~2–4 min end to end.
  For **image-to-video** (animate a still as the first frame), pass
  `image: { imageBytes: <base64>, mimeType }` alongside `prompt` to
  generateVideos (SDK type `Image` = imageBytes | gcsUri + mimeType). This is
  how PIXEL/Imagen stills feed Veo for brand-consistent clips — see
  `generateVeoClipFromPixelStill` in auto-video-producer (PIXEL still ->
  Veo seedImage, with text-only fallback on PIXEL failure).

Any code that picks an endpoint for an image/video model must branch on the slug
(`/^imagen/i`, `/^veo/i`). `pixel-image-agent` and the boot self-test
(`agent-self-test.ts` probeImage) both branch this way — note `/image/i` also
matches "imagen" (substring), so an Imagen slug falls into the image self-test
branch and **must** use `:predict` there or it falsely reports "primary degraded".

## Agent assignment pattern
- PIXEL & PEXEL → primary `GEMINI_IMAGEN` (Imagen 4); Nano Banana Pro + the
  image fallback stay in `PIXEL_IMAGE_CANDIDATES`. The executor routes BOTH
  PIXEL and PEXEL through `pixelGenerateImage` so the dashboard model == the
  model that actually renders.
- PRISM → keep provider **claude** (a chat model so the boot self-test passes)
  and add a `render-tool:<veo slug>` specialty tag. **Never** pin PRISM's primary
  provider model to Veo — a non-chat model 404s the v1 self-test and flips the
  agent offline (same trap that hit AURORA with tts-1-hd). PRISM *calls* Veo via
  `services/gemini-video.ts` behind its director/storyboard flow.

**Why:** matching the dashboard model to the real generation model was an
explicit goal; the endpoint/slug traps above each cost a 404 or a false-offline
when crossed.

## Runtime fallback alarm
A CI test guards the *constants*, but a live degradation (Imagen primary throws
→ pixelGenerateImage succeeds on Nano Banana) or a bad env override pins a
non-Veo/non-Imagen slug at runtime with no committed-code change. Both paths now
raise a deduped SENTINEL alert (`sentinel.notifyMarketingModelFallback`, type
`model_fallback`, division marketing, priority 1) reporting actual-vs-expected
slug + any set env override. The alert call is fire-and-forget (`.catch`) so it
never blocks image/video delivery. The image rule fires unless the used model is
*exactly* the Imagen primary AND matches `/^imagen/i`; the video rule fires when
the used model fails `/^veo-3\.1/i`.

## Strict mode (MARKETING_VISUAL_STRICT)
Opt-in env flag `MARKETING_VISUAL_STRICT=true` (default unset = permissive,
ships the off-model asset as before). When on, an off-family render is treated
as a failure: `pixelGenerateImage()` returns `success:false` when the used
model isn't the Imagen primary, and `generateVeoVideo()` returns
`success:false` when the used model fails `/^veo-3\.1/i`. **Order matters: the
SENTINEL fallback alert still fires first, then the call returns the rejection**
— so operators are notified even though no asset ships. Same off-family
predicates as the runtime fallback alarm above; the strict check just gates a
`return success:false` after the existing `.catch`-guarded alert.

## Strict rejection vs. infra failure (caller side)
A strict-mode `success:false` carries a structured `rejection`
(`{reason:'off_model_strict', summary, actualModel, expectedModel}`) on both
`PixelGenerateResult` and `VeoGenerateResult` — present ONLY for brand-safety
off-model rejections, absent on true infra failures (no key, model error,
timeout). Callers branch on `rejection` to distinguish the two:
- agent-executor PIXEL/PEXEL path: a `rejection` marks the task `failed`
  terminally with an off-model errorLog + a `brand_safety_rejection` trustee
  alert, and returns early **without throwing** — so the deterministic rejection
  does NOT go through the generic retry / circuit-breaker churn (retrying would
  just re-render the same off-family model and falsely pause the agent).
- `generateVeoClipFromPixelStill` (auto-video-producer): a PIXEL `rejection` is
  surfaced as a VeoGenerateResult rejection instead of silently falling back to
  text-only Veo (which would hide the rejection from operators).
**Why:** Task #521 made strict mode return `success:false`, but every caller
treated it like any infra failure; operators couldn't tell "rejected for brand
safety (off-model)" from a real outage.

**Enum gotcha:** `model_fallback` is a value on the `sentinel_notification_type`
pgEnum. drizzle-kit push can't add enum values cleanly, so a boot-time
`ALTER TYPE ... ADD VALUE IF NOT EXISTS` in index.ts ensures it on dev/prod —
same surgical pattern as the training-table column ensures. A DB provisioned
before a value was added rejects the INSERT with `invalid input value for enum`;
this also bit pre-existing `industry_intel`/`daily_digest` in the dev DB.
