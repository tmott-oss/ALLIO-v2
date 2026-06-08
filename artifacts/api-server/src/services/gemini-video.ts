/**
 * Veo 3.1 cinematic video generation via the Gemini integration.
 *
 * Veo answers the long-running `:predictLongRunning` endpoint (SDK
 * `ai.models.generateVideos()`), returns an operation that must be polled with
 * `ai.operations.getVideosOperation()` until `done`, then the MP4 is pulled to
 * disk with `ai.files.download()`. Bare slugs only — the direct GEMINI_API_KEY
 * path 404s on `google/`-prefixed IDs (see utils/gemini-models.ts).
 *
 * This is the PRISM render tool, exposed as a generation option behind the
 * existing director/storyboard flow (see auto-video-producer). It is NOT a
 * replacement for the ffmpeg assembly pipeline.
 */

import fs from 'fs/promises';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { resolveGeminiKey } from '../utils/provider-keys';
import { GEMINI_VIDEO, GEMINI_VIDEO_FAST } from '../utils/gemini-models';
import { sentinel } from './sentinel';

const OUTPUT_DIR = path.join(process.cwd(), 'client', 'public', 'uploads', 'veo');

/** Marketing video must run on a Veo 3.1 model — anything else is a fallback. */
const VEO_31_RE = /^veo-3\.1/i;

/**
 * Env vars that can repoint the Veo model. If any is set, it is surfaced in the
 * fallback alert so operators can clear a stale override.
 */
const VEO_ENV_OVERRIDES = ['GEMINI_VIDEO_MODEL', 'GEMINI_VIDEO_FAST_MODEL'];

/** Format the currently-set video-model env overrides for an alert, or null. */
function describeVideoEnvOverrides(): string | null {
  const set = VEO_ENV_OVERRIDES.filter((v) => process.env[v]);
  if (!set.length) return null;
  return set.map((v) => `${v}=${process.env[v]}`).join(', ');
}

/**
 * Strict mode (MARKETING_VISUAL_STRICT=true) treats an off-family render as a
 * failure: when the rendered model is NOT a Veo 3.1 model, generateVeoVideo()
 * returns success:false (still raising the SENTINEL alert) instead of shipping
 * the off-brand clip. Default is permissive — the off-model video is returned
 * as before.
 */
function isStrictModeEnabled(): boolean {
  return process.env.MARKETING_VISUAL_STRICT === 'true';
}

/**
 * A seed image fed to Veo as the first frame (image-to-video). Supply either a
 * local file `path` (e.g. a PIXEL/Imagen still on disk) or raw base64
 * `imageBytes`. The MIME type is inferred from the path extension when omitted.
 */
export interface VeoSeedImage {
  /** Local file path to read the first-frame image from. */
  path?: string;
  /** Base64-encoded image bytes (alternative to `path`). */
  imageBytes?: string;
  /** MIME type; inferred from the path extension when omitted (defaults to image/png). */
  mimeType?: string;
}

export interface VeoGenerateOptions {
  /** Use the faster, lower-cost Veo 3.1 tier (veo-3.1-fast-generate-preview). */
  fast?: boolean;
  /** Max time (ms) to poll the long-running operation before giving up. */
  timeoutMs?: number;
  /** Poll interval (ms) between operation status checks. */
  pollIntervalMs?: number;
  /** Optional aspect ratio passed through to Veo (e.g. '16:9', '9:16'). */
  aspectRatio?: string;
  /**
   * Optional first-frame seed image for image-to-video. When provided, Veo
   * animates from this still instead of generating purely from the text prompt,
   * yielding far more brand-consistent clips (e.g. a PIXEL/Imagen output).
   */
  seedImage?: VeoSeedImage;
}

/** Infer an image MIME type from a file path extension. */
function inferImageMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.png':
    default:
      return 'image/png';
  }
}

/**
 * Resolve a VeoSeedImage into the SDK's `{ imageBytes, mimeType }` shape,
 * reading from disk when a path is supplied. Returns null when no usable seed
 * image is present.
 */
async function resolveSeedImage(
  seed?: VeoSeedImage,
): Promise<{ imageBytes: string; mimeType: string } | null> {
  if (!seed) return null;

  if (seed.imageBytes) {
    return {
      imageBytes: seed.imageBytes,
      mimeType: seed.mimeType || 'image/png',
    };
  }

  if (seed.path) {
    const buf = await fs.readFile(seed.path);
    return {
      imageBytes: buf.toString('base64'),
      mimeType: seed.mimeType || inferImageMimeType(seed.path),
    };
  }

  return null;
}

/**
 * Distinct reason carried on a success:false result when the clip was refused
 * for *brand safety* (off the expected Veo 3.1 family) under
 * MARKETING_VISUAL_STRICT — as opposed to a true infrastructure failure (no key,
 * timeout, empty operation). Callers use this to surface "rejected for brand
 * safety (off-model)" with the actual-vs-expected model distinctly from an infra
 * failure. Structurally identical to pixel-image-agent's MarketingVisualRejection.
 */
export interface MarketingVisualRejection {
  reason: 'off_model_strict';
  /** Operator-facing one-liner describing the rejection. */
  summary: string;
  /** The model that actually rendered the (rejected) clip. */
  actualModel: string;
  /** The expected brand-safe model the render should have used. */
  expectedModel: string;
}

export interface VeoGenerateResult {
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Generate a single short cinematic clip from a text prompt using Veo 3.1.
 * Reports back the exact model slug used; never silently falls back to a
 * different/older model — a failure returns success:false with the error.
 */
export async function generateVeoVideo(
  prompt: string,
  options: VeoGenerateOptions = {},
): Promise<VeoGenerateResult> {
  const apiKey = resolveGeminiKey();
  if (!apiKey) {
    return {
      success: false,
      error: 'Veo is offline: GEMINI_API_KEY is not configured.',
    };
  }

  const model = options.fast ? GEMINI_VIDEO_FAST : GEMINI_VIDEO;
  const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000;
  const pollIntervalMs = options.pollIntervalMs ?? 10_000;

  const ai = new GoogleGenAI({ apiKey });

  try {
    const seedImage = await resolveSeedImage(options.seedImage);
    console.log(
      `[VEO] Generating video via ${model}${seedImage ? ' (image-to-video)' : ''} for prompt: ${prompt.slice(0, 80)}…`,
    );

    const config: Record<string, unknown> = {};
    if (options.aspectRatio) config.aspectRatio = options.aspectRatio;

    let operation: any = await ai.models.generateVideos({
      model,
      prompt,
      ...(seedImage ? { image: seedImage } : {}),
      ...(Object.keys(config).length ? { config } : {}),
    } as any);

    const deadline = Date.now() + timeoutMs;
    while (!operation?.done) {
      if (Date.now() > deadline) {
        return {
          success: false,
          modelUsed: model,
          error: `Veo generation timed out after ${Math.round(timeoutMs / 1000)}s (operation still running).`,
        };
      }
      await sleep(pollIntervalMs);
      operation = await ai.operations.getVideosOperation({ operation });
      console.log(`[VEO] Polling ${model}… done=${!!operation?.done}`);
    }

    const generated = (operation as any)?.response?.generatedVideos?.[0];
    const video = generated?.video;
    if (!video) {
      const err = (operation as any)?.error;
      return {
        success: false,
        modelUsed: model,
        error: `Veo ${model} returned no video. ${err ? JSON.stringify(err).slice(0, 200) : 'Empty operation response.'}`,
      };
    }

    await fs.mkdir(OUTPUT_DIR, { recursive: true });
    const filename = `veo_${Date.now()}.mp4`;
    const filepath = path.join(OUTPUT_DIR, filename);

    await ai.files.download({ file: video, downloadPath: filepath } as any);

    const stat = await fs.stat(filepath).catch(() => null);
    if (!stat || stat.size === 0) {
      return {
        success: false,
        modelUsed: model,
        error: `Veo ${model} produced an empty file at ${filepath}.`,
      };
    }

    const publicUrl = `/uploads/veo/${filename}`;
    console.log(`[VEO] Saved ${publicUrl} (${stat.size} bytes, model=${model})`);

    // Runtime fallback alarm: Marketing video must run on a Veo 3.1 model. If
    // an env override (GEMINI_VIDEO_MODEL / GEMINI_VIDEO_FAST_MODEL) repointed
    // us to an unexpected slug, alert operators. Fire-and-forget so alerting
    // never breaks video delivery.
    if (!VEO_31_RE.test(model)) {
      console.warn(`[VEO] Runtime model fallback: used ${model}, expected a veo-3.1 model`);
      const expected = options.fast ? GEMINI_VIDEO_FAST : GEMINI_VIDEO;
      sentinel
        .notifyMarketingModelFallback({
          pipeline: `Veo video generation (${options.fast ? 'fast' : 'standard'} tier)`,
          agentId: 'PRISM',
          expectedModel: expected,
          actualModel: model,
          envOverride: describeVideoEnvOverrides(),
        })
        .catch((e) => console.warn('[VEO] Failed to raise fallback alert:', e?.message ?? e));

      // Strict mode: refuse to ship an off-brand clip. The alert above still
      // fires; we just return a failure instead of the off-family asset.
      if (isStrictModeEnabled()) {
        console.warn(
          `[VEO] MARKETING_VISUAL_STRICT is on — rejecting off-family render from ${model}.`,
        );
        const summary = `Rejected for brand safety (off-model): rendered ${model}, expected Veo 3.1 ${expected}.`;
        return {
          success: false,
          modelUsed: model,
          error: `Veo strict mode: rendered model ${model} is off the expected Veo 3.1 family (expected ${expected}); video rejected.`,
          rejection: {
            reason: 'off_model_strict',
            summary,
            actualModel: model,
            expectedModel: expected,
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
    const msg = err?.message || String(err);
    console.error(`[VEO] Model ${model} failed: ${msg}`);
    return { success: false, modelUsed: model, error: msg };
  }
}

/** Status report mirroring getPixelStatus — used for dashboards/self-test wiring. */
export function getVeoStatus(): {
  available: boolean;
  provider: 'gemini-video';
  model: string;
  reason: string;
} {
  const key = resolveGeminiKey();
  if (!key) {
    return {
      available: false,
      provider: 'gemini-video',
      model: GEMINI_VIDEO,
      reason: 'No GEMINI_API_KEY configured — Veo cannot generate video',
    };
  }
  return {
    available: true,
    provider: 'gemini-video',
    model: GEMINI_VIDEO,
    reason: `Ready (standard=${GEMINI_VIDEO}, fast=${GEMINI_VIDEO_FAST})`,
  };
}
