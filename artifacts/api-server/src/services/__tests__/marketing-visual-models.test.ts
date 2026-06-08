/**
 * Task #510 — Guard against a silent fallback to old image/video models.
 *
 * The Imagen 4 / Veo 3.1 marketing-visual upgrade (Task #502) was only
 * validated by a manual smoke script (scripts/smoke-marketing-visuals.ts).
 * Nothing committed asserted that:
 *   - PIXEL & PEXEL still resolve to an Imagen model, and
 *   - the video path still resolves to a Veo 3.1 model.
 * A reverted slug, a stale env override, or a regressed candidate order could
 * silently route Marketing back to an old/dummy model with no alarm. This test
 * mocks the @google/genai SDK (NO live API calls) and asserts the model each
 * path actually uses, so any such regression fails CI loudly.
 */

import { describe, expect, it } from 'vitest';

// ── Mock the filesystem so the services never touch disk ────────────────────
import { vi } from 'vitest';

vi.mock('fs/promises', () => {
  const api = {
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
    stat: vi.fn(async () => ({ size: 4242 })),
  };
  return { ...api, default: api };
});

// ── Mock provider keys so the services believe Gemini is configured ─────────
vi.mock('../../utils/provider-keys', () => ({
  resolveGeminiKey: () => 'test-key',
  resolveOpenAIKey: () => 'test-key',
  resolveAnthropicKey: () => 'test-key',
  hasOpenRouterKey: () => true,
  hasHuggingFaceKey: () => true,
  hasAbacusKey: () => true,
}));

// ── Mock the Gemini SDK so image/video "generation" returns instantly ───────
// Each method echoes success so the service reports its chosen model slug
// (modelUsed) without any network round-trip.
const generateImagesMock = vi.fn(async () => ({
  generatedImages: [{ image: { imageBytes: Buffer.from('fake-image').toString('base64') } }],
}));
const generateContentMock = vi.fn(async () => ({
  candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from('fake-image').toString('base64') } }] } }],
}));
const generateVideosMock = vi.fn(async () => ({
  done: true,
  response: { generatedVideos: [{ video: { uri: 'mock://video' } }] },
}));
const downloadMock = vi.fn(async () => undefined);

vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = {
      generateImages: generateImagesMock,
      generateContent: generateContentMock,
      generateVideos: generateVideosMock,
    };
    operations = {
      getVideosOperation: vi.fn(async ({ operation }: any) => operation),
    };
    files = { download: downloadMock };
  },
}));

const { pixelGenerateImage, PIXEL_IMAGE_CANDIDATES } = await import('../pixel-image-agent');
const { generateVeoVideo } = await import('../gemini-video');
const { AGENT_MODEL_ASSIGNMENTS } = await import('../sentinel-orchestrator');
const { GEMINI_IMAGEN, GEMINI_IMAGE, GEMINI_VIDEO, GEMINI_VIDEO_FAST } = await import('../../utils/gemini-models');
const { sentinel } = await import('../sentinel');

// Spy on the real SENTINEL alert hook so the fallback tests never touch the DB
// and we can assert exactly what operators would be told.
const fallbackSpy = vi
  .spyOn(sentinel, 'notifyMarketingModelFallback')
  .mockResolvedValue(undefined as never);

const IMAGEN_RE = /^imagen/i;
const VEO_31_RE = /^veo-3\.1/i;

describe('Marketing image path resolves to an Imagen model (no silent fallback)', () => {
  it('pixelGenerateImage() generates via an Imagen primary model', async () => {
    const res = await pixelGenerateImage('a calm minimalist brand hero, soft morning light');
    expect(res.success).toBe(true);
    expect(res.modelUsed).toMatch(IMAGEN_RE);
    // It must be the Imagen :predict (generateImages) endpoint, not the
    // generateContent endpoint that the older Gemini image models use.
    expect(generateImagesMock).toHaveBeenCalledTimes(1);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('PIXEL_IMAGE_CANDIDATES is led by the Imagen primary', () => {
    expect(PIXEL_IMAGE_CANDIDATES[0]).toBe(GEMINI_IMAGEN);
    expect(PIXEL_IMAGE_CANDIDATES[0]).toMatch(IMAGEN_RE);
  });

  it('PIXEL & PEXEL dashboard primary models are Imagen', () => {
    expect(AGENT_MODEL_ASSIGNMENTS.PIXEL.model).toMatch(IMAGEN_RE);
    expect(AGENT_MODEL_ASSIGNMENTS.PEXEL.model).toMatch(IMAGEN_RE);
  });
});

describe('Marketing video path resolves to a Veo 3.1 model (no silent fallback)', () => {
  it('generateVeoVideo() (standard tier) uses a Veo 3.1 model', async () => {
    const res = await generateVeoVideo('a slow cinematic dolly over a misty meadow at sunrise');
    expect(res.success).toBe(true);
    expect(res.modelUsed).toMatch(VEO_31_RE);
    expect(res.modelUsed).toBe(GEMINI_VIDEO);
    expect(generateVideosMock).toHaveBeenCalled();
  });

  it('generateVeoVideo() (fast tier) uses a Veo 3.1 model', async () => {
    const res = await generateVeoVideo('a gentle camera push over golden light', { fast: true });
    expect(res.success).toBe(true);
    expect(res.modelUsed).toMatch(VEO_31_RE);
    expect(res.modelUsed).toBe(GEMINI_VIDEO_FAST);
  });

  it('PRISM exposes a Veo 3.1 render-tool tag', () => {
    const renderTag = AGENT_MODEL_ASSIGNMENTS.PRISM.specialty?.find((s) => s.startsWith('render-tool:'));
    expect(renderTag).toBeDefined();
    expect(renderTag!.replace('render-tool:', '')).toMatch(VEO_31_RE);
  });
});

describe('Runtime fallback raises a SENTINEL operator alert', () => {
  it('PIXEL alerts when it falls back off the Imagen primary at runtime', async () => {
    fallbackSpy.mockClear();
    generateImagesMock.mockClear();
    generateContentMock.mockClear();

    // Imagen primary throws once → the loop advances to the next candidate
    // (Nano Banana via generateContent), simulating a live degradation.
    generateImagesMock.mockRejectedValueOnce(new Error('imagen unavailable'));

    const res = await pixelGenerateImage('a brand hero in soft morning light');
    expect(res.success).toBe(true);
    expect(res.modelUsed).toBe(GEMINI_IMAGE); // not the Imagen primary
    expect(res.modelUsed).not.toMatch(IMAGEN_RE);

    expect(fallbackSpy).toHaveBeenCalledTimes(1);
    const arg = fallbackSpy.mock.calls[0][0];
    expect(arg.agentId).toBe('PIXEL');
    expect(arg.expectedModel).toBe(GEMINI_IMAGEN);
    expect(arg.actualModel).toBe(GEMINI_IMAGE);
  });

  it('PIXEL does NOT alert on the happy Imagen path', async () => {
    fallbackSpy.mockClear();
    const res = await pixelGenerateImage('a calm minimalist hero');
    expect(res.success).toBe(true);
    expect(res.modelUsed).toMatch(IMAGEN_RE);
    expect(fallbackSpy).not.toHaveBeenCalled();
  });

  it('Veo alerts when an env override repoints it off veo-3.1', async () => {
    fallbackSpy.mockClear();
    const prev = process.env.GEMINI_VIDEO_MODEL;
    process.env.GEMINI_VIDEO_MODEL = 'veo-2.0-generate-001';
    vi.resetModules();
    try {
      const { generateVeoVideo: gvv } = await import('../gemini-video');
      // Re-spy on the freshly re-imported sentinel singleton.
      const { sentinel: freshSentinel } = await import('../sentinel');
      const freshSpy = vi
        .spyOn(freshSentinel, 'notifyMarketingModelFallback')
        .mockResolvedValue(undefined as never);

      const res = await gvv('a cinematic dolly over a misty meadow');
      expect(res.success).toBe(true);
      expect(res.modelUsed).toBe('veo-2.0-generate-001');
      expect(res.modelUsed).not.toMatch(VEO_31_RE);

      expect(freshSpy).toHaveBeenCalledTimes(1);
      const arg = freshSpy.mock.calls[0][0];
      expect(arg.agentId).toBe('PRISM');
      expect(arg.actualModel).toBe('veo-2.0-generate-001');
      expect(arg.envOverride).toContain('GEMINI_VIDEO_MODEL=veo-2.0-generate-001');
    } finally {
      if (prev === undefined) delete process.env.GEMINI_VIDEO_MODEL;
      else process.env.GEMINI_VIDEO_MODEL = prev;
      vi.resetModules();
    }
  });
});

describe('Strict mode (MARKETING_VISUAL_STRICT) rejects off-family renders', () => {
  it('PIXEL returns success:false (still alerting) when off the Imagen family in strict mode', async () => {
    const prev = process.env.MARKETING_VISUAL_STRICT;
    process.env.MARKETING_VISUAL_STRICT = 'true';
    vi.resetModules();
    try {
      const { pixelGenerateImage: pgi } = await import('../pixel-image-agent');
      const { GEMINI_IMAGEN: imagen, GEMINI_IMAGE: image } = await import('../../utils/gemini-models');
      const { sentinel: freshSentinel } = await import('../sentinel');
      const freshSpy = vi
        .spyOn(freshSentinel, 'notifyMarketingModelFallback')
        .mockResolvedValue(undefined as never);

      // Imagen primary throws → loop advances to Nano Banana (off-family).
      generateImagesMock.mockRejectedValueOnce(new Error('imagen unavailable'));

      const res = await pgi('a brand hero in soft morning light');
      expect(res.success).toBe(false);
      expect(res.modelUsed).toBe(image);
      expect(res.error).toMatch(/strict mode/i);

      // The structured rejection lets callers distinguish a brand-safety
      // rejection from a generic infrastructure failure.
      expect(res.rejection).toBeDefined();
      expect(res.rejection?.reason).toBe('off_model_strict');
      expect(res.rejection?.actualModel).toBe(image);
      expect(res.rejection?.expectedModel).toBe(imagen);
      expect(res.rejection?.summary).toMatch(/off-model/i);

      // The operator alert still fires even though the asset is rejected.
      expect(freshSpy).toHaveBeenCalledTimes(1);
      const arg = freshSpy.mock.calls[0][0];
      expect(arg.agentId).toBe('PIXEL');
      expect(arg.expectedModel).toBe(imagen);
      expect(arg.actualModel).toBe(image);
    } finally {
      if (prev === undefined) delete process.env.MARKETING_VISUAL_STRICT;
      else process.env.MARKETING_VISUAL_STRICT = prev;
      vi.resetModules();
    }
  });

  it('PIXEL still returns the asset on the happy Imagen path in strict mode', async () => {
    const prev = process.env.MARKETING_VISUAL_STRICT;
    process.env.MARKETING_VISUAL_STRICT = 'true';
    vi.resetModules();
    try {
      const { pixelGenerateImage: pgi } = await import('../pixel-image-agent');
      const { sentinel: freshSentinel } = await import('../sentinel');
      const freshSpy = vi
        .spyOn(freshSentinel, 'notifyMarketingModelFallback')
        .mockResolvedValue(undefined as never);

      const res = await pgi('a calm minimalist hero');
      expect(res.success).toBe(true);
      expect(res.modelUsed).toMatch(IMAGEN_RE);
      expect(freshSpy).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.MARKETING_VISUAL_STRICT;
      else process.env.MARKETING_VISUAL_STRICT = prev;
      vi.resetModules();
    }
  });

  it('Veo returns success:false (still alerting) when off veo-3.1 in strict mode', async () => {
    const prevStrict = process.env.MARKETING_VISUAL_STRICT;
    const prevModel = process.env.GEMINI_VIDEO_MODEL;
    process.env.MARKETING_VISUAL_STRICT = 'true';
    process.env.GEMINI_VIDEO_MODEL = 'veo-2.0-generate-001';
    vi.resetModules();
    try {
      const { generateVeoVideo: gvv } = await import('../gemini-video');
      const { sentinel: freshSentinel } = await import('../sentinel');
      const freshSpy = vi
        .spyOn(freshSentinel, 'notifyMarketingModelFallback')
        .mockResolvedValue(undefined as never);

      const res = await gvv('a cinematic dolly over a misty meadow');
      expect(res.success).toBe(false);
      expect(res.modelUsed).toBe('veo-2.0-generate-001');
      expect(res.error).toMatch(/strict mode/i);

      // The structured rejection lets callers distinguish a brand-safety
      // rejection from a generic infrastructure failure.
      expect(res.rejection).toBeDefined();
      expect(res.rejection?.reason).toBe('off_model_strict');
      expect(res.rejection?.actualModel).toBe('veo-2.0-generate-001');
      expect(res.rejection?.summary).toMatch(/off-model/i);

      // The operator alert still fires even though the clip is rejected.
      expect(freshSpy).toHaveBeenCalledTimes(1);
      expect(freshSpy.mock.calls[0][0].agentId).toBe('PRISM');
    } finally {
      if (prevStrict === undefined) delete process.env.MARKETING_VISUAL_STRICT;
      else process.env.MARKETING_VISUAL_STRICT = prevStrict;
      if (prevModel === undefined) delete process.env.GEMINI_VIDEO_MODEL;
      else process.env.GEMINI_VIDEO_MODEL = prevModel;
      vi.resetModules();
    }
  });

  it('Veo still returns the clip on a veo-3.1 model in strict mode', async () => {
    const prev = process.env.MARKETING_VISUAL_STRICT;
    process.env.MARKETING_VISUAL_STRICT = 'true';
    vi.resetModules();
    try {
      const { generateVeoVideo: gvv } = await import('../gemini-video');
      const { GEMINI_VIDEO: video } = await import('../../utils/gemini-models');
      const { sentinel: freshSentinel } = await import('../sentinel');
      const freshSpy = vi
        .spyOn(freshSentinel, 'notifyMarketingModelFallback')
        .mockResolvedValue(undefined as never);

      const res = await gvv('a slow cinematic dolly over a misty meadow at sunrise');
      expect(res.success).toBe(true);
      expect(res.modelUsed).toBe(video);
      expect(res.modelUsed).toMatch(VEO_31_RE);
      expect(freshSpy).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.MARKETING_VISUAL_STRICT;
      else process.env.MARKETING_VISUAL_STRICT = prev;
      vi.resetModules();
    }
  });
});
