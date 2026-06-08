import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { useVideoPlayer } from '@/lib/video';
import { Scene1 } from './video_scenes/Scene1';
import { Scene2 } from './video_scenes/Scene2';
import { Scene3 } from './video_scenes/Scene3';
import { Scene4 } from './video_scenes/Scene4';
import { Scene5 } from './video_scenes/Scene5';
import { Scene6 } from './video_scenes/Scene6';

export const SCENE_DURATIONS = {
  problem: 14000,
  mission: 14000,
  meetAllio: 22000,
  workflow: 32000,
  whyAllio: 12000,
  cta: 11000,
};

const CAPTION_IN_DELAY_MS = 250;

export type CaptionLocale = 'en' | 'es';

type CaptionEntry = { text: Record<CaptionLocale, string>; voDurationMs: number };

const SCENE_CAPTIONS: Record<string, CaptionEntry> = {
  problem: {
    text: {
      en: 'For decades, insurance has dictated the rhythm of medicine. Seven-minute visits. Burned-out physicians. Care guided by billing codes, not by healing.',
      es: 'Durante décadas, los seguros han dictado el ritmo de la medicina. Consultas de siete minutos. Médicos agotados. Una atención guiada por códigos de facturación, no por la sanación.',
    },
    voDurationMs: 9800,
  },
  mission: {
    text: {
      en: 'There is another way. A model built on nature over synthetic. On root cause over symptom. On the freedom to practice medicine the way you were trained to.',
      es: 'Existe otro camino. Un modelo basado en lo natural antes que en lo sintético. En la causa raíz antes que en el síntoma. En la libertad de ejercer la medicina como te formaron para hacerlo.',
    },
    voDurationMs: 10100,
  },
  meetAllio: {
    text: {
      en: 'Meet Allio. A network of intelligent divisions and AI agents working alongside you. From intake to protocol to compliance, Allio runs the operational layer of your practice, so you can focus on the patient in front of you.',
      es: 'Te presentamos a Allio. Una red de divisiones inteligentes y agentes de IA que trabajan a tu lado. Desde la admisión hasta el protocolo y el cumplimiento normativo, Allio se encarga de la capa operativa de tu consulta, para que tú te concentres en el paciente que tienes delante.',
    },
    voDurationMs: 14000,
  },
  workflow: {
    text: {
      en: "Here is how a visit moves through Allio. You sign in once. Hippocrates surfaces root cause vectors. Vision AI extracts your notes. A draft protocol assembles from the FFPMA catalog. The membership packet — addendum, HIPAA waiver, consent — is generated for the patient's state and routed through SignNow. You review. You approve. The administrative burden disappears.",
      es: 'Así avanza una consulta a través de Allio. Inicias sesión una sola vez. Hippocrates identifica los vectores de causa raíz. Vision AI extrae tus notas. Un borrador de protocolo se ensambla desde el catálogo de FFPMA. El paquete de membresía —adenda, exención HIPAA, consentimiento— se genera según el estado del paciente y se enruta por SignNow. Tú revisas. Tú apruebas. La carga administrativa desaparece.',
    },
    voDurationMs: 25300,
  },
  whyAllio: {
    text: {
      en: 'Paperwork last. Always. Your time belongs to the patient, not the clipboard. Allio handles the rest, quietly, in the background.',
      es: 'El papeleo, al final. Siempre. Tu tiempo le pertenece al paciente, no al portapapeles. Allio se encarga del resto, en silencio, en segundo plano.',
    },
    voDurationMs: 9300,
  },
  cta: {
    text: {
      en: 'This is the Forgotten Formula PMA. This is Allio. Join the network. Apply at forgottenformulapma.com.',
      es: 'Esta es la Forgotten Formula PMA. Este es Allio. Únete a la red. Solicita tu ingreso en forgottenformulapma.com.',
    },
    voDurationMs: 7400,
  },
};

const SCENE_COMPONENTS: Record<string, React.ComponentType> = {
  problem: Scene1,
  mission: Scene2,
  meetAllio: Scene3,
  workflow: Scene4,
  whyAllio: Scene5,
  cta: Scene6,
};

const SCENE_START_SEC: Record<string, number> = (() => {
  const out: Record<string, number> = {};
  let cumulativeMs = 0;
  for (const [key, ms] of Object.entries(SCENE_DURATIONS)) {
    out[key] = cumulativeMs / 1000;
    cumulativeMs += ms;
  }
  return out;
})();

const AUDIO_SEEK_EPSILON_SEC = 0.18;

export default function VideoTemplate({
  durations = SCENE_DURATIONS,
  loop = true,
  muted = false,
  captionsEnabled = true,
  onSceneChange,
  captionLocale = 'en',
}: {
  durations?: Record<string, number>;
  loop?: boolean;
  muted?: boolean;
  captionsEnabled?: boolean;
  onSceneChange?: (sceneKey: string) => void;
  captionLocale?: CaptionLocale;
} = {}) {
  const { currentSceneKey } = useVideoPlayer({ durations, loop });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [captionVisible, setCaptionVisible] = useState(false);

  useEffect(() => {
    onSceneChange?.(currentSceneKey);
  }, [currentSceneKey, onSceneChange]);

  const baseSceneKey = currentSceneKey.replace(/_r[12]$/, '') as keyof typeof SCENE_DURATIONS;
  const SceneComponent = SCENE_COMPONENTS[baseSceneKey];
  const captionEntry = SCENE_CAPTIONS[baseSceneKey];
  const caption = captionEntry
    ? { text: captionEntry.text[captionLocale] ?? captionEntry.text.en, voDurationMs: captionEntry.voDurationMs }
    : undefined;

  useEffect(() => {
    setCaptionVisible(false);
    if (!caption) return;
    const sceneMs = durations[baseSceneKey] ?? 0;
    const holdMs = Math.min(caption.voDurationMs + 600, Math.max(0, sceneMs - CAPTION_IN_DELAY_MS - 400));
    const inTimer = setTimeout(() => setCaptionVisible(true), CAPTION_IN_DELAY_MS);
    const outTimer = setTimeout(() => setCaptionVisible(false), CAPTION_IN_DELAY_MS + holdMs);
    return () => {
      clearTimeout(inTimer);
      clearTimeout(outTimer);
    };
  }, [currentSceneKey, baseSceneKey, caption, durations]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 1.0;
    const targetTime = SCENE_START_SEC[baseSceneKey] ?? 0;
    if (Math.abs(audio.currentTime - targetTime) > AUDIO_SEEK_EPSILON_SEC) {
      audio.currentTime = targetTime;
    }
    audio.play().catch(() => {});
  }, [currentSceneKey, baseSceneKey, muted]);

  return (
    <div className="relative w-full h-screen overflow-hidden bg-[var(--color-bg-dark)] font-body text-white">
      {/* Persistent Background */}
      <div className="absolute inset-0 z-0">
        <motion.div
          className="absolute w-[80vw] h-[80vw] rounded-full blur-[120px] opacity-20 pointer-events-none"
          style={{ background: 'radial-gradient(circle, var(--color-primary), transparent)' }}
          animate={{
            x: ['-20%', '30%', '-10%', '-20%'],
            y: ['-10%', '20%', '50%', '-10%'],
            scale: [1, 1.2, 0.8, 1],
          }}
          transition={{ duration: 30, repeat: Infinity, ease: 'linear' }}
        />
        <motion.div
          className="absolute right-0 bottom-0 w-[60vw] h-[60vw] rounded-full blur-[100px] opacity-15 pointer-events-none"
          style={{ background: 'radial-gradient(circle, var(--color-accent), transparent)' }}
          animate={{
            x: ['20%', '-20%', '10%', '20%'],
            y: ['20%', '-10%', '-30%', '20%'],
            scale: [0.8, 1.1, 1, 0.8],
          }}
          transition={{ duration: 25, repeat: Infinity, ease: 'linear' }}
        />
      </div>

      <AnimatePresence mode="popLayout">
        {SceneComponent && <SceneComponent key={currentSceneKey} />}
      </AnimatePresence>

      <div className="absolute inset-x-0 bottom-0 z-30 flex justify-center pointer-events-none px-[6vw] pb-[4vh]">
        <AnimatePresence mode="wait">
          {caption && captionVisible && captionsEnabled && (
            <motion.div
              key={currentSceneKey}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.45, ease: 'easeOut' }}
              className="max-w-[78vw] rounded-md bg-black/70 backdrop-blur-sm px-[2.2vw] py-[1.4vh] text-center font-body text-white text-[1.55vw] leading-snug shadow-lg ring-1 ring-white/10"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.6)' }}
            >
              {caption.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <audio
        ref={audioRef}
        src={`${import.meta.env.BASE_URL}audio/composite_audio.mp3`}
        preload="auto"
        autoPlay
        muted={muted}
      />
    </div>
  );
}
