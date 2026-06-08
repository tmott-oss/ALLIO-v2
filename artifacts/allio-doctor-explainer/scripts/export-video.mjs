#!/usr/bin/env node
// Export the Allio Doctor Explainer Video to MP4.
//
// Renders the live artifact in headless Chromium via Playwright, captures the
// recorded webm, and muxes it with the pre-built composite_audio.mp3 to
// produce a shareable MP4.
//
// Usage:
//   pnpm --filter @workspace/allio-doctor-explainer exec node scripts/export-video.mjs
//
// Requires the artifact's dev (or preview) server to be running on PORT.

import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const artifactDir = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT ?? 23228);
const BASE_PATH = process.env.BASE_PATH ?? '/allio-doctor-explainer/';
const TOTAL_RUNTIME_SEC = 105;
const TAIL_BUFFER_SEC = 2;
const WIDTH = Number(process.env.EXPORT_WIDTH ?? 1920);
const HEIGHT = Number(process.env.EXPORT_HEIGHT ?? 1080);
const OUTPUT_PATH = path.join(artifactDir, 'dist', 'allio-doctor-explainer.mp4');
const COMPOSITE_AUDIO = path.join(artifactDir, 'public', 'audio', 'composite_audio.mp3');

const url = `http://127.0.0.1:${PORT}${BASE_PATH}`;

async function main() {
  if (!existsSync(COMPOSITE_AUDIO)) {
    throw new Error(`Missing composite audio: ${COMPOSITE_AUDIO}`);
  }

  const recordDir = mkdtempSync(path.join(tmpdir(), 'allio-explainer-record-'));
  console.log(`[export] launching chromium, recording to ${recordDir}`);

  const browser = await chromium.launch({
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--disable-blink-features=AutomationControlled',
    ],
  });

  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    recordVideo: { dir: recordDir, size: { width: WIDTH, height: HEIGHT } },
    deviceScaleFactor: 1,
    bypassCSP: true,
  });

  const page = await context.newPage();
  page.on('pageerror', (err) => console.error('[page-error]', err.message));
  page.on('requestfailed', (req) => console.error('[req-failed]', req.url(), req.failure()?.errorText));
  page.on('response', (res) => {
    if (res.status() >= 400) console.error('[bad-resp]', res.status(), res.url());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('[console-error]', msg.text());
  });

  // Provide a no-op recording bridge so the hook's lifecycle does not block on
  // a missing external recorder.
  await page.addInitScript(() => {
    /* eslint-disable */
    // @ts-ignore
    window.startRecording = async () => {};
    // @ts-ignore
    window.stopRecording = () => {};
  });

  console.log(`[export] navigating to ${url}`);
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });

  // Wait for the first scene to mount before starting the clock.
  await page.waitForFunction(() => document.querySelectorAll('video, [class*="absolute"]').length > 0, {
    timeout: 30_000,
  });

  const recordSec = TOTAL_RUNTIME_SEC + TAIL_BUFFER_SEC;
  console.log(`[export] recording for ${recordSec}s`);
  await page.waitForTimeout(recordSec * 1000);

  console.log('[export] flushing recording');
  const videoHandle = page.video();
  await page.close();
  await context.close();
  await browser.close();

  // Locate the produced webm.
  const webmFiles = readdirSync(recordDir).filter((f) => f.endsWith('.webm'));
  if (!webmFiles.length) throw new Error('No webm produced by Playwright');
  const webmPath = path.join(recordDir, webmFiles[0]);
  console.log(`[export] captured ${webmPath}`);

  mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  console.log(`[export] muxing audio + video -> ${OUTPUT_PATH}`);

  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      '-i', webmPath,
      '-i', COMPOSITE_AUDIO,
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-t', String(TOTAL_RUNTIME_SEC),
      '-vf', `scale=${WIDTH}:${HEIGHT}:flags=lanczos,format=yuv420p`,
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '18',
      '-profile:v', 'high',
      '-level', '4.1',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      '-shortest',
      OUTPUT_PATH,
    ],
    { stdio: 'inherit' },
  );

  rmSync(recordDir, { recursive: true, force: true });
  console.log(`[export] done -> ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error('[export] failed:', err);
  process.exit(1);
});
