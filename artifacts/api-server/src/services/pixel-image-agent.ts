// PIXEL: design/visual-identity agent driven by Gemini image generation.
// The legacy Canva Connect + Playwright path is preserved in canva-agent.ts
// for reactivation if a Canva Enterprise account becomes available.

import fs from 'fs/promises';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { resolveGeminiKey } from '../utils/provider-keys';
import {
  GEMINI_IMAGEN,
  GEMINI_IMAGE,
  GEMINI_IMAGE_FALLBACK,
} from '../utils/gemini-models';
import { sentinel } from './sentinel';

/**
 * Env vars that can repoint the PIXEL image candidates. If any is set, it is
 * surfaced in the fallback alert so operators can clear a stale override.
 */
const PIXEL_IMAGE_ENV_OVERRIDES = ['GEMINI_IMAGEN_MODEL', 'GEMINI_IMAGE_MODEL'];

/** Format the currently-set image-model env overrides for an alert, or null. */
function describeImageEnvOverrides(): string | null {
  const set = PIXEL_IMAGE_ENV_OVERRIDES.filter((v) => process.env[v]);
  if (!set.length) return null;
  return set.map((v) => `${v}=${process.env[v]}`).join(', ');
}

/**
 * Ordered image-model candidate list, primary first. As of Task #502:
 *   1. Imagen 4 (GEMINI_IMAGEN)        — flagship brand image generation
 *   2. Nano Banana Pro (GEMINI_IMAGE)  — retained for layout/visual creation
 *   3. gemini-3-pro-image (FALLBACK)   — last-known-stable safety net
 * Imagen models use the generateImages() / :predict API; the Gemini image
 * models (nano-banana, gemini-*-image) use generateContent() with an IMAGE
 * response modality. pixelGenerateImage() branches on the slug.
 */
export const PIXEL_IMAGE_CANDIDATES = [
  GEMINI_IMAGEN,
  GEMINI_IMAGE,
  GEMINI_IMAGE_FALLBACK,
];

/** Imagen models answer :predict, not :generateContent. */
function isImagenModel(model: string): boolean {
  return /^imagen/i.test(model);
}

/**
 * Strict mode (MARKETING_VISUAL_STRICT=true) treats an off-family render as a
 * failure: when the only successful candidate is NOT the expected Imagen
 * primary, pixelGenerateImage() returns success:false (still raising the
 * SENTINEL alert) instead of shipping the off-brand image. Default is
 * permissive — the off-model asset is returned as before.
 */
function isStrictModeEnabled(): boolean {
  return process.env.MARKETING_VISUAL_STRICT === 'true';
}

/**
 * Distinct reason carried on a success:false result when the render was refused
 * for *brand safety* (off the expected model family) under
 * MARKETING_VISUAL_STRICT — as opposed to a true infrastructure failure (no key,
 * model error, empty bytes). Callers use this to surface "rejected for brand
 * safety (off-model)" with the actual-vs-expected model, and to skip the
 * retry/circuit-breaker churn that a deterministic rejection would otherwise
 * trigger.
 */
export interface MarketingVisualRejection {
  reason: 'off_model_strict';
  /** Operator-facing one-liner describing the rejection. */
  summary: string;
  /** The model that actually rendered the (rejected) asset. */
  actualModel: string;
  /** The expected brand-safe model the render should have used. */
  expectedModel: string;
}

export interface PixelGenerateResult {
  success: boolean;
  outputUrl?: string;
  outputPath?: string;
  modelUsed?: string;
  error?: string;
  /**
   * Set only when success=false specifically due to a strict-mode brand-safety
   * rejection (off-model). Absent on infrastructure failures.
   */
  rejection?: MarketingVisualRejection;
}

const OUTPUT_DIR = path.join(process.cwd(), 'client', 'public', 'uploads', 'pixel');

/**
 * Lightweight status report — used by the /api/sentinel/agents/health
 * endpoint and by the boot self-test gate to decide whether PIXEL is
 * dispatchable.
 */
export function getPixelStatus(): {
  available: boolean;
  provider: 'gemini-image';
  model: string;
  reason: string;
} {
  const key = resolveGeminiKey();
  if (!key) {
    return {
      available: false,
      provider: 'gemini-image',
      model: GEMINI_IMAGEN,
      reason: 'No GEMINI_API_KEY configured — PIXEL cannot generate images',
    };
  }
  return {
    available: true,
    provider: 'gemini-image',
    model: GEMINI_IMAGEN,
    reason: `Ready (primary=${GEMINI_IMAGEN}, candidates=${PIXEL_IMAGE_CANDIDATES.join(', ')})`,
  };
}

/**
 * Generate a marketing/design image from a natural-language prompt.
 * Tries the configured Gemini image model first, falls back to the
 * known-stable 2.5 model on a model-not-found error.
 */
export async function pixelGenerateImage(prompt: string): Promise<PixelGenerateResult> {
  const apiKey = resolveGeminiKey();
  if (!apiKey) {
    return {
      success: false,
      error: 'PIXEL is offline: GEMINI_API_KEY is not configured.',
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = PIXEL_IMAGE_CANDIDATES;

  let lastErr = '';
  for (const model of candidates) {
    try {
      console.log(`[PIXEL] Generating image via ${model} for prompt: ${prompt.slice(0, 80)}…`);

      let base64: string | undefined;

      if (isImagenModel(model)) {
        // Imagen 4 tier — uses the generateImages() / :predict endpoint and
        // returns the bytes under generatedImages[].image.imageBytes.
        const response = await ai.models.generateImages({
          model,
          prompt,
          config: { numberOfImages: 1 },
        });
        base64 = (response as any)?.generatedImages?.[0]?.image?.imageBytes;
        if (!base64) {
          lastErr = `Imagen model ${model} returned no image bytes`;
          console.warn(`[PIXEL] ${lastErr}`);
          continue;
        }
      } else {
        // Gemini image models (nano-banana, gemini-*-image) — inline base64
        // data under the response candidate parts via generateContent().
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
        });
        const parts = (response as any)?.candidates?.[0]?.content?.parts || [];
        const imagePart = parts.find((p: any) => p?.inlineData?.data);
        if (!imagePart?.inlineData?.data) {
          const text = (response as any)?.text || 'No image part in response';
          lastErr = `Model ${model} returned no image: ${String(text).slice(0, 160)}`;
          console.warn(`[PIXEL] ${lastErr}`);
          continue;
        }
        base64 = imagePart.inlineData.data;
      }

      if (!base64) {
        lastErr = `Model ${model} returned no image bytes`;
        console.warn(`[PIXEL] ${lastErr}`);
        continue;
      }

      const buf = Buffer.from(base64, 'base64');
      await fs.mkdir(OUTPUT_DIR, { recursive: true });
      const filename = `pixel_${Date.now()}.png`;
      const filepath = path.join(OUTPUT_DIR, filename);
      await fs.writeFile(filepath, buf);

      const publicUrl = `/uploads/pixel/${filename}`;
      console.log(`[PIXEL] Saved ${publicUrl} (${buf.length} bytes, model=${model})`);

      // Runtime fallback alarm: we expect the Imagen primary (GEMINI_IMAGEN).
      // If we succeeded on anything else — a later candidate (Nano Banana /
      // gemini-3-pro-image) or an env override pinned to a non-Imagen slug —
      // operators get a SENTINEL alert. Fire-and-forget so alerting never
      // breaks image delivery.
      const offFamily = model !== GEMINI_IMAGEN || !isImagenModel(model);
      if (offFamily) {
        console.warn(
          `[PIXEL] Runtime model fallback: used ${model}, expected Imagen primary ${GEMINI_IMAGEN}`,
        );
        sentinel
          .notifyMarketingModelFallback({
            pipeline: 'PIXEL image generation',
            agentId: 'PIXEL',
            expectedModel: GEMINI_IMAGEN,
            actualModel: model,
            envOverride: describeImageEnvOverrides(),
          })
          .catch((e) => console.warn('[PIXEL] Failed to raise fallback alert:', e?.message ?? e));

        // Strict mode: refuse to ship an off-brand image. The alert above still
        // fires; we just return a failure instead of the off-family asset.
        if (isStrictModeEnabled()) {
          console.warn(
            `[PIXEL] MARKETING_VISUAL_STRICT is on — rejecting off-family render from ${model}.`,
          );
          const summary = `Rejected for brand safety (off-model): rendered ${model}, expected Imagen primary ${GEMINI_IMAGEN}.`;
          return {
            success: false,
            modelUsed: model,
            error: `PIXEL strict mode: rendered model ${model} is off the expected Imagen family (primary ${GEMINI_IMAGEN}); image rejected.`,
            rejection: {
              reason: 'off_model_strict',
              summary,
              actualModel: model,
              expectedModel: GEMINI_IMAGEN,
            },
          };
        }
      }

      return {
        success: true,
        outputUrl: publicUrl,
        outputPath: filepath,
        modelUsed: model,
      };
    } catch (err: any) {
      lastErr = err?.message || String(err);
      console.warn(`[PIXEL] Model ${model} failed: ${lastErr}`);
      // Try the fallback model on the next iteration
    }
  }

  return {
    success: false,
    error: `PIXEL image generation failed across all candidate models. Last error: ${lastErr}`,
  };
}
