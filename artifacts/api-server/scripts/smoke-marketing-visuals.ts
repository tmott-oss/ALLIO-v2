/**
 * Smoke-validate the Marketing visual model upgrade (Task #502):
 *   1. Generate one image via Imagen 4 (pixel-image-agent primary).
 *   2. Generate one short clip via Veo 3.1 (gemini-video service).
 * Reports the exact model each path used and fails loudly (exit 1) on any
 * silent fallback to a non-Imagen / non-Veo model.
 *
 *   pnpm --filter @workspace/api-server exec tsx scripts/smoke-marketing-visuals.ts
 */

import 'dotenv/config';
import { pixelGenerateImage } from '../src/services/pixel-image-agent';
import { generateVeoVideo } from '../src/services/gemini-video';
import { GEMINI_IMAGEN, GEMINI_VIDEO, GEMINI_VIDEO_FAST } from '../src/utils/gemini-models';

async function main() {
  let failed = false;

  // ── 1. Imagen 4 image ─────────────────────────────────────────────────────
  console.log(`\n[SMOKE] Imagen image generation (expecting primary=${GEMINI_IMAGEN})…`);
  const img = await pixelGenerateImage(
    'A serene minimalist brand hero image: a single glowing seed sprouting in soft morning light, healing wellness aesthetic, muted earth tones',
  );
  if (!img.success) {
    console.error(`[SMOKE] ❌ Image generation FAILED: ${img.error}`);
    failed = true;
  } else {
    console.log(`[SMOKE] ✅ Image generated via ${img.modelUsed} → ${img.outputPath}`);
    if (!/^imagen/i.test(img.modelUsed || '')) {
      console.error(`[SMOKE] ❌ Expected an Imagen model, got "${img.modelUsed}" (silent fallback to an older model).`);
      failed = true;
    }
  }

  // ── 2. Veo 3.1 video (fast tier for a quicker smoke) ──────────────────────
  console.log(`\n[SMOKE] Veo video generation (expecting ${GEMINI_VIDEO_FAST} or ${GEMINI_VIDEO})…`);
  const vid = await generateVeoVideo(
    'A slow cinematic dolly shot over a calm misty meadow at sunrise, soft golden light, gentle camera motion',
    { fast: true, timeoutMs: 6 * 60 * 1000 },
  );
  if (!vid.success) {
    console.error(`[SMOKE] ❌ Video generation FAILED (model=${vid.modelUsed}): ${vid.error}`);
    failed = true;
  } else {
    console.log(`[SMOKE] ✅ Video generated via ${vid.modelUsed} → ${vid.outputPath}`);
    if (!/^veo-3\.1/i.test(vid.modelUsed || '')) {
      console.error(`[SMOKE] ❌ Expected a Veo 3.1 model, got "${vid.modelUsed}".`);
      failed = true;
    }
  }

  console.log(`\n[SMOKE] ${failed ? '❌ FAILED' : '✅ PASSED'} — Imagen 4 + Veo 3.1 marketing visual smoke.`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('[SMOKE] Unhandled error:', err);
  process.exit(1);
});
