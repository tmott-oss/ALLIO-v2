# Allio Doctor Explainer — Voiceover Script

Narrator: George (ElevenLabs voice `JBFqnCBsd6RMkjVDRZzb`) — warm, captivating storyteller. Each line begins ~250 ms after the scene starts so it lands once the visual is established.

| Scene | Key | Duration | Starts at | VO duration |
| --- | --- | --- | --- | --- |
| 1 | `problem` | 14.0 s | 0.00 s | ~9.8 s |
| 2 | `mission` | 14.0 s | 14.00 s | ~10.1 s |
| 3 | `meetAllio` | 22.0 s | 28.00 s | ~14.0 s |
| 4 | `workflow` | 32.0 s | 50.00 s | ~25.3 s |
| 5 | `whyAllio` | 12.0 s | 82.00 s | ~9.3 s |
| 6 | `cta` | 11.0 s | 94.00 s | ~7.4 s |

## Scene 1 — The Problem (`vo_problem.mp3`)
> **EN:** For decades, insurance has dictated the rhythm of medicine. Seven-minute visits. Burned-out physicians. Care guided by billing codes, not by healing.
>
> **ES:** Durante décadas, los seguros han dictado el ritmo de la medicina. Consultas de siete minutos. Médicos agotados. Una atención guiada por códigos de facturación, no por la sanación.

## Scene 2 — The Mission (`vo_mission.mp3`)
> **EN:** There is another way. A model built on nature over synthetic. On root cause over symptom. On the freedom to practice medicine the way you were trained to.
>
> **ES:** Existe otro camino. Un modelo basado en lo natural antes que en lo sintético. En la causa raíz antes que en el síntoma. En la libertad de ejercer la medicina como te formaron para hacerlo.

## Scene 3 — Meet Allio (`vo_meetAllio.mp3`)
> **EN:** Meet Allio. A network of intelligent divisions and AI agents working alongside you. From intake to protocol to compliance, Allio runs the operational layer of your practice, so you can focus on the patient in front of you.
>
> **ES:** Te presentamos a Allio. Una red de divisiones inteligentes y agentes de IA que trabajan a tu lado. Desde la admisión hasta el protocolo y el cumplimiento normativo, Allio se encarga de la capa operativa de tu consulta, para que tú te concentres en el paciente que tienes delante.

## Scene 4 — Workflow (`vo_workflow.mp3`)
> **EN:** Here is how a visit moves through Allio. You sign in once. Hippocrates surfaces root cause vectors. Vision AI extracts your notes. A draft protocol assembles from the FFPMA catalog. The membership packet — addendum, HIPAA waiver, consent — is generated for the patient's state and routed through SignNow. You review. You approve. The administrative burden disappears.
>
> **ES:** Así avanza una consulta a través de Allio. Inicias sesión una sola vez. Hippocrates identifica los vectores de causa raíz. Vision AI extrae tus notas. Un borrador de protocolo se ensambla desde el catálogo de FFPMA. El paquete de membresía —adenda, exención HIPAA, consentimiento— se genera según el estado del paciente y se enruta por SignNow. Tú revisas. Tú apruebas. La carga administrativa desaparece.

## Scene 5 — Why Allio (`vo_whyAllio.mp3`)
> **EN:** Paperwork last. Always. Your time belongs to the patient, not the clipboard. Allio handles the rest, quietly, in the background.
>
> **ES:** El papeleo, al final. Siempre. Tu tiempo le pertenece al paciente, no al portapapeles. Allio se encarga del resto, en silencio, en segundo plano.

## Scene 6 — Call to Action (`vo_cta.mp3`)
> **EN:** This is the Forgotten Formula PMA. This is Allio. Join the network. Apply at forgottenformulapma.com.
>
> **ES:** Esta es la Forgotten Formula PMA. Este es Allio. Únete a la red. Solicita tu ingreso en forgottenformulapma.com.

## Mix

`composite_audio.mp3` mixes background music (ducked to 0.22) with all six VO clips delayed to their canonical scene-start offsets +250 ms, clamped to the 105 s video runtime. Rebuild it with:

```bash
ffmpeg -y \
  -i bg_music.mp3 \
  -i vo_problem.mp3 -i vo_mission.mp3 -i vo_meetAllio.mp3 \
  -i vo_workflow.mp3 -i vo_whyAllio.mp3 -i vo_cta.mp3 \
  -filter_complex "[0:a]volume=0.22[m];\
[1:a]volume=1.0,adelay=250|250[v1];\
[2:a]volume=1.0,adelay=14250|14250[v2];\
[3:a]volume=1.0,adelay=28250|28250[v3];\
[4:a]volume=1.0,adelay=50250|50250[v4];\
[5:a]volume=1.0,adelay=82250|82250[v5];\
[6:a]volume=1.0,adelay=94250|94250[v6];\
[m][v1][v2][v3][v4][v5][v6]amix=inputs=7:duration=longest:dropout_transition=0:normalize=0[out]" \
  -map "[out]" -t 105 -c:a libmp3lame -b:a 192k composite_audio.mp3
```
