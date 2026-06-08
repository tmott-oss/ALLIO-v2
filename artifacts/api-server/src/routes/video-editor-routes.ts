import { type Express, type Request, type Response } from 'express';
import { z } from 'zod';
import * as fs from 'fs';
import * as path from 'path';
import { eq, desc, or } from 'drizzle-orm';
import { db } from '../db';
import { videoEdits, pipelineRuns, type VideoSceneManifest } from '@shared/schema';
import { requireRole, getUserId } from '../working-auth';
import {
  listLocalRenderedVideos,
  resolveVideoById,
  readManifestSidecar,
  startRender,
  getJob,
  cancelJob,
  subscribeJob,
  fetchBackgroundMusicChoices,
  downloadDriveAssetToTemp,
} from '../services/video-editor';

const sceneSchema = z.object({
  id: z.string(),
  name: z.string(),
  narration: z.string().default(''),
  duration: z.number().min(0.5).max(120),
  assetType: z.enum(['image', 'video']),
  assetPath: z.string().optional(),
  assetDriveId: z.string().optional(),
  textOverlay: z
    .object({
      text: z.string(),
      fontFamily: z.string().optional(),
      fontSize: z.number().int().min(8).max(200).optional(),
      color: z.string().optional(),
      position: z.enum(['top', 'center', 'bottom']).optional(),
    })
    .optional(),
  narrationOverridePath: z.string().optional(),
  narrationVoice: z.string().optional(),
});

const manifestSchema = z.object({
  version: z.literal(1).default(1),
  videoId: z.string(),
  title: z.string(),
  templateId: z.string().optional(),
  voiceStyle: z.string().optional(),
  musicPath: z.string().optional(),
  musicDriveId: z.string().optional(),
  resolution: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .optional(),
  fps: z.number().int().min(1).max(120).optional(),
  scenes: z.array(sceneSchema).min(1),
  parentRunId: z.string().optional(),
  createdAt: z.string().optional(),
});

const EDITOR_ROLES = ['admin', 'trustee'] as const;

export function registerVideoEditorRoutes(app: Express) {
  // List videos available to edit (local rendered videos with sidecar manifests)
  app.get('/api/video-editor/videos', requireRole(...EDITOR_ROLES), async (_req: Request, res: Response) => {
    try {
      const videos = await listLocalRenderedVideos();
      res.json({ videos });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Load a single video + its manifest
  app.get('/api/video-editor/video/:id', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const full = resolveVideoById(req.params.id);
      if (!full) return res.status(404).json({ error: 'Video not found' });
      const manifest = await readManifestSidecar(full);
      const stat = fs.statSync(full);
      res.json({
        id: req.params.id,
        filename: path.basename(full),
        size: stat.size,
        createdAt: stat.mtime.toISOString(),
        streamUrl: `/api/video-editor/stream/${req.params.id}`,
        manifest,
        hasManifest: !!manifest,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Stream MP4 with range support
  app.get('/api/video-editor/stream/:id', requireRole(...EDITOR_ROLES), (req: Request, res: Response) => {
    const full = resolveVideoById(req.params.id);
    if (!full) return res.status(404).end();
    const stat = fs.statSync(full);
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(full).pipe(res);
      return;
    }
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunksize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(full, { start, end }).pipe(res);
  });

  // Save / update edit draft
  app.post('/api/video-editor/drafts', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const schema = z.object({
        id: z.string().optional(),
        parentVideoId: z.string(),
        parentRunId: z.string().optional(),
        title: z.string().optional(),
        manifestSnapshot: manifestSchema.optional(),
        draftState: manifestSchema,
      });
      const body = schema.parse(req.body);
      const userId = getUserId(req);
      const full = resolveVideoById(body.parentVideoId);
      if (!full) return res.status(404).json({ error: 'Parent video not found' });

      if (body.id) {
        const [updated] = await db
          .update(videoEdits)
          .set({
            title: body.title,
            draftState: body.draftState as any,
            updatedAt: new Date(),
          })
          .where(eq(videoEdits.id, body.id))
          .returning();
        return res.json({ edit: updated });
      }

      const snapshot = body.manifestSnapshot ?? (await readManifestSidecar(full));
      const [created] = await db
        .insert(videoEdits)
        .values({
          parentVideoPath: full,
          parentRunId: body.parentRunId,
          editorId: userId ?? undefined,
          title: body.title ?? body.draftState.title,
          status: 'draft',
          manifestSnapshot: (snapshot ?? {}) as any,
          draftState: body.draftState as any,
        })
        .returning();
      res.json({ edit: created });
    } catch (e: any) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: e.message });
    }
  });

  // List drafts for a parent video
  app.get('/api/video-editor/drafts', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const parentVideoId = String(req.query.parentVideoId || '');
      const full = parentVideoId ? resolveVideoById(parentVideoId) : null;
      const userId = getUserId(req);
      const where = full
        ? eq(videoEdits.parentVideoPath, full)
        : userId
        ? eq(videoEdits.editorId, userId)
        : undefined;
      const rows = where
        ? await db.select().from(videoEdits).where(where).orderBy(desc(videoEdits.updatedAt))
        : await db.select().from(videoEdits).orderBy(desc(videoEdits.updatedAt)).limit(50);
      res.json({ edits: rows });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Version chain: all edits whose parentRunId == :parentRunId
  app.get('/api/video-editor/versions/:parentRunId', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const parentRunId = req.params.parentRunId;
      const rows = await db
        .select()
        .from(videoEdits)
        .where(
          or(eq(videoEdits.parentRunId, parentRunId), eq(videoEdits.id, parentRunId)),
        )
        .orderBy(desc(videoEdits.createdAt));
      const parentRun = await db
        .select()
        .from(pipelineRuns)
        .where(eq(pipelineRuns.id, parentRunId))
        .limit(1);
      res.json({ versions: rows, parentRun: parentRun[0] ?? null });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Available Drive music tracks
  app.get('/api/video-editor/music', requireRole(...EDITOR_ROLES), async (_req: Request, res: Response) => {
    try {
      const music = await fetchBackgroundMusicChoices();
      res.json({ music });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Materialize a Drive asset locally (for swap-image/swap-music)
  app.post('/api/video-editor/materialize-drive', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const body = z
        .object({ driveId: z.string(), ext: z.string().regex(/^\.[a-z0-9]{2,5}$/i) })
        .parse(req.body);
      const localPath = await downloadDriveAssetToTemp(body.driveId, body.ext);
      res.json({ localPath });
    } catch (e: any) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: e.message });
    }
  });

  // TTS preview / replace narration
  app.post('/api/video-editor/tts', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          text: z.string().min(1).max(5000),
          voice: z.enum(['female', 'male', 'neutral']).default('neutral'),
        })
        .parse(req.body);
      const { generateSpeech } = await import('../services/huggingface-audio');
      const result = await generateSpeech({ text: body.text, voice: body.voice });
      // Save to temp so the renderer can pick it up
      const ext = result.format === 'audio/mp3' ? 'mp3' : 'wav';
      const fs2 = await import('fs/promises');
      const TEMP_DIR = path.join(process.cwd(), 'temp_video_assets');
      await fs2.mkdir(TEMP_DIR, { recursive: true });
      const out = path.join(TEMP_DIR, `editor_tts_${Date.now()}.${ext}`);
      await fs2.writeFile(out, Buffer.from(result.audioBase64, 'base64'));
      res.json({ localPath: out, format: result.format, audioBase64: result.audioBase64 });
    } catch (e: any) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: e.message });
    }
  });

  // Start render
  app.post('/api/video-editor/render', requireRole(...EDITOR_ROLES), async (req: Request, res: Response) => {
    try {
      const body = z
        .object({
          editId: z.string(),
          manifest: manifestSchema,
          uploadToDrive: z.boolean().default(true),
        })
        .parse(req.body);

      // Persist a pipelineRun for the child + flip edit to rendering
      const userId = getUserId(req);
      const [run] = await db
        .insert(pipelineRuns)
        .values({
          initiatedBy: userId ?? undefined,
          currentStage: 'presentation',
          overallStatus: 'in_progress',
          stages: [
            {
              stage: 'presentation',
              status: 'in_progress',
              startedAt: new Date().toISOString(),
            },
          ] as any,
        })
        .returning();

      await db
        .update(videoEdits)
        .set({
          status: 'rendering',
          childRunId: run.id,
          renderProgress: 0,
          renderMessage: 'Render started',
          updatedAt: new Date(),
        })
        .where(eq(videoEdits.id, body.editId));

      const job = startRender({
        editId: body.editId,
        manifest: body.manifest as VideoSceneManifest,
        uploadToDrive: body.uploadToDrive,
        onComplete: async (j) => {
          try {
            if (j.status === 'complete') {
              await db
                .update(videoEdits)
                .set({
                  status: 'complete',
                  renderProgress: 100,
                  renderMessage: j.message,
                  outputVideoPath: j.outputPath,
                  outputDriveFileId: j.driveFileId,
                  outputDriveLink: j.driveLink,
                  completedAt: new Date(),
                  updatedAt: new Date(),
                })
                .where(eq(videoEdits.id, body.editId));
              await db
                .update(pipelineRuns)
                .set({
                  currentStage: 'delivery',
                  overallStatus: 'completed',
                  driveFileUrl: j.driveLink,
                  completedAt: new Date(),
                  updatedAt: new Date(),
                })
                .where(eq(pipelineRuns.id, run.id));
            } else {
              await db
                .update(videoEdits)
                .set({
                  status: j.status === 'cancelled' ? 'cancelled' : 'failed',
                  renderMessage: j.message,
                  errorMessage: j.error,
                  updatedAt: new Date(),
                })
                .where(eq(videoEdits.id, body.editId));
              await db
                .update(pipelineRuns)
                .set({
                  overallStatus: j.status === 'cancelled' ? 'skipped' : 'failed',
                  errorMessage: j.error,
                  updatedAt: new Date(),
                })
                .where(eq(pipelineRuns.id, run.id));
            }
          } catch (err) {
            console.error('[VideoEditor] onComplete db error:', err);
          }
        },
      });

      // Subscribe to update DB progress
      subscribeJob(job.id, async (j) => {
        try {
          await db
            .update(videoEdits)
            .set({ renderProgress: j.progress, renderMessage: j.message, updatedAt: new Date() })
            .where(eq(videoEdits.id, body.editId));
        } catch {}
      });

      res.json({ jobId: job.id, childRunId: run.id });
    } catch (e: any) {
      if (e instanceof z.ZodError) return res.status(400).json({ error: e.errors });
      res.status(500).json({ error: e.message });
    }
  });

  // SSE progress
  app.get('/api/video-editor/render/:jobId/progress', requireRole(...EDITOR_ROLES), (req: Request, res: Response) => {
    const job = getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (j: { status: string; progress: number; message: string; error?: string; outputPath?: string; driveLink?: string }) => {
      res.write(`data: ${JSON.stringify(j)}\n\n`);
    };
    // Initial snapshot
    send(job);
    const unsubscribe = subscribeJob(job.id, (j) => {
      send(j);
      if (j.status === 'complete' || j.status === 'failed' || j.status === 'cancelled') {
        try { res.end(); } catch {}
        unsubscribe();
      }
    });
    req.on('close', () => unsubscribe());
  });

  // Cancel render
  app.post('/api/video-editor/render/:jobId/cancel', requireRole(...EDITOR_ROLES), (req: Request, res: Response) => {
    const ok = cancelJob(req.params.jobId);
    res.json({ ok });
  });

  // Status poll fallback
  app.get('/api/video-editor/render/:jobId', requireRole(...EDITOR_ROLES), (req: Request, res: Response) => {
    const job = getJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const { ffmpegProc, ...rest } = job as any;
    res.json(rest);
  });
}
