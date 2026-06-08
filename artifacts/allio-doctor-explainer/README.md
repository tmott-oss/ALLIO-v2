# Allio Doctor Explainer Video

A 90–120s animated explainer video aimed at doctors evaluating the Allio /
Forgotten Formula PMA network. Built with the `video-js` stack (React +
Framer Motion + GSAP + Tailwind), with a real `@react-three/fiber` 3D
moment and a time-synced cinematic audio bed.

## Scene structure (6 chapters · 105s total)

| # | Scene file        | Key      | Duration | Beat                                                                 |
|---|-------------------|----------|----------|----------------------------------------------------------------------|
| 1 | `Scene1.tsx`      | problem  | 14s      | The insurance-driven model and physician burnout.                    |
| 2 | `Scene2.tsx`      | mission  | 14s      | FFPMA — healing first, paperwork last.                               |
| 3 | `Scene3.tsx`      | meetAllio| 22s      | Real Three.js DNA double-helix · 7 divisions · 48 AI agents.         |
| 4 | `Scene4.tsx`      | workflow | 32s      | Six product mini-vignettes: SSO → Intake/HIPPOCRATES → Vision AI → DR. FORMULA → PMA Filing (SignNow + state addendums) → Protocol Queue → Trustee → Google Slides delivery. |
| 5 | `Scene5.tsx`      | whyAllio | 12s      | Why doctors choose Allio — four pillars.                             |
| 6 | `Scene6.tsx`      | cta      | 11s      | Closing wordmark, healing-ring motif, application CTA.               |

Scene keys, components and durations are exported from
`src/components/video/VideoTemplate.tsx` (`SCENE_DURATIONS`,
`SCENE_COMPONENTS`) and consumed by the video player hook.

## Three.js moment

`src/components/video/video_scenes/DNAHelix3D.tsx` renders a real
`@react-three/fiber` double-helix — two parametric strands of spheres
joined by base-pair cylinders, slowly rotating in Allio's brand colours
(cyan `#00D4AA` and gold `#FFD700`). Used as the background for Scene 3.

## Audio

The video plays a single pre-mixed track,
`public/audio/composite_audio.mp3`, which combines:

- `public/audio/bg_music.mp3` — a 105s cinematic instrumental bed, ducked to
  `volume=0.22` to sit under the narrator
- `public/audio/vo_<scene>.mp3` — six per-scene voiceover lines generated with
  ElevenLabs ("George – Warm, Captivating Storyteller"), `adelay`-aligned to
  each scene's start in `SCENE_DURATIONS`

The narrator script and mix recipe live in
[`VOICEOVER_SCRIPT.md`](./VOICEOVER_SCRIPT.md). `VideoTemplate.tsx` plays
`composite_audio.mp3` so both layers are captured during MP4 export. The
on-screen control bar (iframe-only) lets a viewer mute the mix.

### Re-render the composite audio

If a VO line or the background bed changes, regenerate the composite from
`artifacts/allio-doctor-explainer/`:

```bash
ffmpeg -y -i public/audio/bg_music.mp3 \
  -i public/audio/vo_problem.mp3 \
  -i public/audio/vo_mission.mp3 \
  -i public/audio/vo_meetAllio.mp3 \
  -i public/audio/vo_workflow.mp3 \
  -i public/audio/vo_whyAllio.mp3 \
  -i public/audio/vo_cta.mp3 \
  -filter_complex "[0:a]volume=0.22[m];\
[1:a]volume=1.05,adelay=300|300[v1];\
[2:a]volume=1.05,adelay=14300|14300[v2];\
[3:a]volume=1.05,adelay=28300|28300[v3];\
[4:a]volume=1.05,adelay=50300|50300[v4];\
[5:a]volume=1.05,adelay=82300|82300[v5];\
[6:a]volume=1.05,adelay=94400|94400[v6];\
[m][v1][v2][v3][v4][v5][v6]amix=inputs=7:duration=longest:dropout_transition=0:normalize=0[out]" \
  -map "[out]" -t 105 -c:a libmp3lame -b:a 192k \
  public/audio/composite_audio.mp3
```

The narrator script (per-scene VO lines and timings) is duplicated under
`public/audio/voiceover_script.md` for convenience when regenerating
individual VO clips.

## Run locally

```bash
pnpm --filter @workspace/allio-doctor-explainer run dev
```

Then open the artifact via the workspace preview pane (it is registered
at `/allio-doctor-explainer/`).

## Typecheck

```bash
pnpm --filter @workspace/allio-doctor-explainer run typecheck
```

## Export to MP4

The final rendered MP4 lives at:

```
artifacts/allio-doctor-explainer/dist/allio-doctor-explainer.mp4
```

(1920×1080 H.264 + AAC, 105 s, ~9.4 MB — `composite_audio.mp3` embedded.)

To re-render the MP4:

1. Make sure the artifact's dev server is running on its configured port
   (the standard `Start application` workflow brings up
   `artifacts/allio-doctor-explainer: web` on `PORT=23228`).
2. From the repo root, run:

   ```bash
   pnpm --filter @workspace/allio-doctor-explainer exec \
     node scripts/export-video.mjs
   ```

   Override the target server with environment variables when needed:
   `PORT`, `BASE_PATH`, `EXPORT_WIDTH`, `EXPORT_HEIGHT`.

The script (`scripts/export-video.mjs`) launches headless Chromium via
Playwright, records a 1920×1080 WebM of the full 105 s timeline, then
muxes that video with the pre-built `public/audio/composite_audio.mp3`
into an H.264 + AAC MP4 with `+faststart` for web sharing.

`scripts/validate-recording.sh` still guards the `useVideoPlayer`
lifecycle contract — run it after touching video code.
