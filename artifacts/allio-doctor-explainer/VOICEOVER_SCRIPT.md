# Allio Doctor Explainer — Voiceover Script

Narrator voice: ElevenLabs "George – Warm, Captivating Storyteller"
(`voiceId: JBFqnCBsd6RMkjVDRZzb`, model `eleven_multilingual_v2`).

Each VO line is timed to fit its scene with a >=400ms tail buffer. Lines
complement the on-screen kinetic typography rather than reading every word.

| # | Scene key  | Window (s) | VO file               | Line |
|---|------------|-----------:|-----------------------|------|
| 1 | `problem`  | 0 – 14     | `vo_problem.mp3`      | "Modern medicine asks doctors to spend more time on paperwork than on people. Insurance dictates the plan. Six-minute visits replace real care. Burnout follows." |
| 2 | `mission`  | 14 – 28    | `vo_mission.mp3`      | "Forgotten Formula is a Private Membership Association built around a different idea — patients first, paperwork last. Healing, not billing, leads." |
| 3 | `meetAllio`| 28 – 50    | `vo_meetAllio.mp3`    | "Allio is the operating layer for the network. Seven divisions and forty-eight specialized agents coordinate every member, every protocol, every filing — so clinicians can stay focused on the patient in front of them." |
| 4 | `workflow` | 50 – 82    | `vo_workflow.mp3`     | "Single sign-on opens the door. Hippocrates handles intake. Vision A.I. reads labs and imaging. Doctor Formula composes the protocol. The PMA Filing Manager prepares signed addendums in every state. A trustee review releases the plan, and a polished slide deck reaches the patient — automatically." |
| 5 | `whyAllio` | 82 – 94    | `vo_whyAllio.mp3`     | "Doctors choose Allio for autonomy, scale, simpler operations, and a clinically rigorous backbone they can trust." |
| 6 | `cta`      | 94 – 105   | `vo_cta.mp3`          | "Forgotten Formula. Practice the medicine you trained for. Apply at our membership portal." |

## Audio mix

`public/audio/composite_audio.mp3` is the final pre-mix consumed by
`VideoTemplate.tsx`. It layers:

- `bg_music.mp3` ducked to `volume=0.22`
- Each `vo_<scene>.mp3` at `volume=1.05` with `adelay` set to the cumulative
  scene start + 300 ms tail-in (400 ms for `cta`)
- `amix=...:normalize=0` so per-stream volumes are honored
- Clamped to `-t 105` so the audio matches the canonical
  `SCENE_DURATIONS` total runtime

See `scripts/export-video.mjs` for the ffmpeg-based mux step that produces the
final MP4 by combining the recorded WebM with this composite audio.
