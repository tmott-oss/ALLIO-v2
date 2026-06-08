import * as fs from 'fs/promises';
import * as fssync from 'fs';
import * as path from 'path';
import ffmpeg from 'fluent-ffmpeg';
import type { VideoSceneManifest, VideoEditSceneManifest } from '@shared/schema';
import { generateSpeech } from './huggingface-audio';
import {
  trimVideoClip,
  getMediaDuration,
  mergeAudioTracks,
  concatenateAudioFiles,
  createMixedMediaSlideshow,
  type MixedMediaAsset,
} from './video-production';
import {
  uploadVideoToMarketing,
  downloadFileById,
  scanForBackgroundMusic,
} from './drive';

const OUTPUT_DIR = path.join(process.cwd(), 'generated_videos');
const TEMP_DIR = path.join(process.cwd(), 'temp_video_assets');

async function ensureDirs() {
  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await fs.mkdir(TEMP_DIR, { recursive: true });
}

export interface RenderJob {
  id: string;
  editId: string;
  status: 'queued' | 'running' | 'complete' | 'failed' | 'cancelled';
  progress: number;
  message: string;
  cancelled: boolean;
  startedAt: number;
  outputPath?: string;
  driveLink?: string;
  driveFileId?: string;
  error?: string;
  ffmpegProc?: any;
}

const jobs = new Map<string, RenderJob>();
const subscribers = new Map<string, Set<(j: RenderJob) => void>>();

export function getJob(id: string): RenderJob | undefined {
  return jobs.get(id);
}

export function listJobsForEdit(editId: string): RenderJob[] {
  return Array.from(jobs.values()).filter(j => j.editId === editId);
}

export function subscribeJob(id: string, cb: (j: RenderJob) => void): () => void {
  if (!subscribers.has(id)) subscribers.set(id, new Set());
  subscribers.get(id)!.add(cb);
  return () => subscribers.get(id)?.delete(cb);
}

function emit(job: RenderJob) {
  subscribers.get(job.id)?.forEach(cb => {
    try { cb(job); } catch {}
  });
}

export function cancelJob(id: string): boolean {
  const job = jobs.get(id);
  if (!job) return false;
  job.cancelled = true;
  if (job.ffmpegProc && typeof job.ffmpegProc.kill === 'function') {
    try { job.ffmpegProc.kill('SIGKILL'); } catch {}
  }
  job.status = 'cancelled';
  job.message = 'Render cancelled by user';
  emit(job);
  return true;
}

export async function writeManifestSidecar(
  videoPath: string,
  manifest: VideoSceneManifest,
): Promise<string> {
  const manifestPath = `${videoPath}.manifest.json`;
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  return manifestPath;
}

export async function readManifestSidecar(videoPath: string): Promise<VideoSceneManifest | null> {
  try {
    const raw = await fs.readFile(`${videoPath}.manifest.json`, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function listLocalRenderedVideos(): Promise<Array<{
  id: string;
  filename: string;
  path: string;
  title: string;
  hasManifest: boolean;
  size: number;
  createdAt: string;
}>> {
  await ensureDirs();
  const files = await fs.readdir(OUTPUT_DIR);
  const out: Array<any> = [];
  for (const f of files) {
    if (!f.endsWith('.mp4')) continue;
    const full = path.join(OUTPUT_DIR, f);
    const stat = await fs.stat(full);
    const hasManifest = fssync.existsSync(`${full}.manifest.json`);
    let title = f.replace(/\.mp4$/, '');
    if (hasManifest) {
      try {
        const m = JSON.parse(await fs.readFile(`${full}.manifest.json`, 'utf-8'));
        if (m.title) title = m.title;
      } catch {}
    }
    out.push({
      id: encodeURIComponent(f),
      filename: f,
      path: full,
      title,
      hasManifest,
      size: stat.size,
      createdAt: stat.mtime.toISOString(),
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function resolveVideoById(id: string): string | null {
  const filename = decodeURIComponent(id);
  if (filename.includes('..') || filename.includes('/')) return null;
  const full = path.join(OUTPUT_DIR, filename);
  if (!fssync.existsSync(full)) return null;
  return full;
}

function escDrawText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function buildDrawTextFilter(overlay: NonNullable<VideoEditSceneManifest['textOverlay']>, w: number, h: number): string {
  const text = escDrawText(overlay.text || '');
  if (!text) return '';
  const fontSize = overlay.fontSize ?? 56;
  const color = overlay.color ?? 'white';
  const pos = overlay.position ?? 'bottom';
  const y =
    pos === 'top' ? 'h*0.08' :
    pos === 'center' ? '(h-text_h)/2' :
    'h*0.85-text_h';
  return `drawtext=text='${text}':fontcolor=${color}:fontsize=${fontSize}:x=(w-text_w)/2:y=${y}:box=1:boxcolor=black@0.45:boxborderw=18`;
}

async function renderScene(
  scene: VideoEditSceneManifest,
  resolution: { width: number; height: number },
  fps: number,
  outputPath: string,
): Promise<void> {
  if (!scene.assetPath || !fssync.existsSync(scene.assetPath)) {
    throw new Error(`Scene ${scene.id} (${scene.name}) is missing asset file`);
  }

  // First make a clean clip at target res/duration
  const cleanClipPath = path.join(TEMP_DIR, `editor_clean_${scene.id}_${Date.now()}.mp4`);
  if (scene.assetType === 'video') {
    await trimVideoClip(scene.assetPath, cleanClipPath, scene.duration, resolution.width, resolution.height, fps);
  } else {
    await new Promise<void>((resolve, reject) => {
      const scaleAndPad = `scale=${resolution.width}:${resolution.height}:force_original_aspect_ratio=decrease,pad=${resolution.width}:${resolution.height}:(ow-iw)/2:(oh-ih)/2:black`;
      ffmpeg()
        .input(scene.assetPath!)
        .inputOptions(['-loop', '1', '-t', String(scene.duration)])
        .complexFilter([`${scaleAndPad},fps=${fps}`])
        .outputOptions(['-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p'])
        .output(cleanClipPath)
        .on('end', () => resolve())
        .on('error', reject)
        .run();
    });
  }

  // Apply text overlay if needed
  if (scene.textOverlay && scene.textOverlay.text) {
    const draw = buildDrawTextFilter(scene.textOverlay, resolution.width, resolution.height);
    await new Promise<void>((resolve, reject) => {
      ffmpeg()
        .input(cleanClipPath)
        .complexFilter([draw])
        .outputOptions(['-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p'])
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', reject)
        .run();
    });
    try { await fs.unlink(cleanClipPath); } catch {}
  } else {
    await fs.rename(cleanClipPath, outputPath);
  }
}

async function generateNarrationFor(
  scene: VideoEditSceneManifest,
  voiceStyle: string,
): Promise<string | null> {
  if (scene.narrationOverridePath && fssync.existsSync(scene.narrationOverridePath)) {
    return scene.narrationOverridePath;
  }
  if (!scene.narration || !scene.narration.trim()) return null;
  const voice = (scene.narrationVoice || voiceStyle) as 'female' | 'male' | 'neutral';
  const result = await generateSpeech({ text: scene.narration, voice });
  const ext = result.format === 'audio/mp3' ? 'mp3' : 'wav';
  const outPath = path.join(TEMP_DIR, `editor_narr_${scene.id}_${Date.now()}.${ext}`);
  await fs.writeFile(outPath, Buffer.from(result.audioBase64, 'base64'));
  return outPath;
}

export interface StartRenderOptions {
  editId: string;
  manifest: VideoSceneManifest;
  uploadToDrive?: boolean;
  onComplete?: (job: RenderJob) => void;
}

export function startRender(opts: StartRenderOptions): RenderJob {
  const jobId = `rj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const job: RenderJob = {
    id: jobId,
    editId: opts.editId,
    status: 'queued',
    progress: 0,
    message: 'Queued',
    cancelled: false,
    startedAt: Date.now(),
  };
  jobs.set(jobId, job);

  (async () => {
    try {
      await ensureDirs();
      const manifest = opts.manifest;
      const resolution = manifest.resolution ?? { width: 1920, height: 1080 };
      const fps = manifest.fps ?? 30;
      const voiceStyle = manifest.voiceStyle ?? 'neutral';

      job.status = 'running';
      job.message = `Rendering ${manifest.scenes.length} scenes`;
      job.progress = 5;
      emit(job);

      const sceneClipPaths: string[] = [];
      const narrationPaths: string[] = [];

      for (let i = 0; i < manifest.scenes.length; i++) {
        if (job.cancelled) throw new Error('cancelled');
        const scene = manifest.scenes[i];

        job.message = `Scene ${i + 1}/${manifest.scenes.length}: rendering "${scene.name}"`;
        job.progress = 5 + Math.floor((i / manifest.scenes.length) * 60);
        emit(job);

        const clipOut = path.join(TEMP_DIR, `editor_scene_${jobId}_${i}.mp4`);
        await renderScene(scene, resolution, fps, clipOut);
        sceneClipPaths.push(clipOut);

        const narr = await generateNarrationFor(scene, voiceStyle);
        if (narr) narrationPaths.push(narr);
      }

      if (job.cancelled) throw new Error('cancelled');

      job.message = 'Combining narration';
      job.progress = 70;
      emit(job);

      let narrationCombined: string | null = null;
      if (narrationPaths.length > 0) {
        narrationCombined = path.join(TEMP_DIR, `editor_narr_combined_${jobId}.aac`);
        await concatenateAudioFiles(narrationPaths, narrationCombined);
      }

      job.message = 'Mixing audio';
      job.progress = 78;
      emit(job);

      let finalAudio: string | null = narrationCombined;
      if (manifest.musicPath && fssync.existsSync(manifest.musicPath) && narrationCombined) {
        const mixed = path.join(TEMP_DIR, `editor_mix_${jobId}.aac`);
        await mergeAudioTracks(narrationCombined, manifest.musicPath, mixed, { musicVolume: 0.15 });
        finalAudio = mixed;
      } else if (manifest.musicPath && fssync.existsSync(manifest.musicPath) && !narrationCombined) {
        finalAudio = manifest.musicPath;
      }

      if (job.cancelled) throw new Error('cancelled');

      job.message = 'Assembling final video';
      job.progress = 85;
      emit(job);

      const assets: MixedMediaAsset[] = await Promise.all(
        sceneClipPaths.map(async (p, idx) => ({
          type: 'video' as const,
          path: p,
          duration: await getMediaDuration(p).catch(() => manifest.scenes[idx].duration),
        }))
      );

      const safeTitle = (manifest.title || 'edited').replace(/[^a-zA-Z0-9]/g, '_');
      const outName = `${safeTitle}_edit_${Date.now()}.mp4`;
      const outPath = path.join(OUTPUT_DIR, outName);
      await createMixedMediaSlideshow(assets, finalAudio, outPath, { resolution, fps });

      if (job.cancelled) throw new Error('cancelled');

      job.outputPath = outPath;
      job.message = 'Writing manifest';
      job.progress = 94;
      emit(job);

      const newManifest: VideoSceneManifest = {
        ...manifest,
        videoId: outName,
        parentRunId: manifest.parentRunId ?? manifest.videoId,
        createdAt: new Date().toISOString(),
      };
      await writeManifestSidecar(outPath, newManifest);

      if (opts.uploadToDrive !== false) {
        job.message = 'Uploading to Drive';
        job.progress = 96;
        emit(job);
        try {
          const up = await uploadVideoToMarketing(outPath, manifest.title || 'Edited');
          if (up.success) {
            job.driveLink = up.driveLink;
            job.driveFileId = up.fileId;
          }
        } catch (e: any) {
          job.message = `Drive upload skipped: ${e.message}`;
        }
      }

      // Cleanup intermediate
      for (const p of sceneClipPaths) { try { await fs.unlink(p); } catch {} }
      for (const p of narrationPaths) { try { await fs.unlink(p); } catch {} }

      job.status = 'complete';
      job.progress = 100;
      job.message = 'Render complete';
      emit(job);
      opts.onComplete?.(job);
    } catch (err: any) {
      if (job.cancelled || err?.message === 'cancelled') {
        job.status = 'cancelled';
        job.message = 'Render cancelled';
      } else {
        job.status = 'failed';
        job.error = err?.message || String(err);
        job.message = `Render failed: ${job.error}`;
      }
      emit(job);
      opts.onComplete?.(job);
    }
  })();

  return job;
}

export async function fetchBackgroundMusicChoices() {
  try {
    return await scanForBackgroundMusic();
  } catch {
    return [];
  }
}

export async function downloadDriveAssetToTemp(driveId: string, ext: string): Promise<string> {
  await ensureDirs();
  const out = path.join(TEMP_DIR, `editor_asset_${driveId}_${Date.now()}${ext}`);
  const ok = await downloadFileById(driveId, out);
  if (!ok) throw new Error('Failed to download Drive asset');
  return out;
}
