import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

const PILLARS = [
  { title: 'Practice Freedom', body: 'Step outside insurance dictates. Practice the medicine you trained for.', color: 'text-white' },
  { title: 'Root-Cause Care', body: 'Vision AI + HIPPOCRATES surface the real driver behind the symptom.', color: 'text-primary' },
  { title: 'AI Handles the Admin', body: 'DR. FORMULA, PMA Filing Manager and the Protocol Queue absorb the paperwork.', color: 'text-accent' },
  { title: 'Ancient Wisdom + AI Precision', body: '48 specialist agents trained on 400+ holistic and clinical references.', color: 'text-white' },
];

export function Scene5() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 400),
      setTimeout(() => setPhase(2), 1900),
      setTimeout(() => setPhase(3), 3400),
      setTimeout(() => setPhase(4), 4900),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <motion.div
      className="absolute inset-0 z-10 flex flex-col items-center justify-center px-16"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 1 }}
    >
      <motion.p
        className="text-[1.6vw] tracking-[0.35em] uppercase text-primary mb-4"
        initial={{ opacity: 0, y: -20 }}
        animate={phase >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }}
        transition={{ duration: 0.8 }}
      >
        Why Doctors Choose Allio
      </motion.p>
      <motion.h2
        className="text-[5vw] font-display font-bold text-center leading-[1.05] mb-12 max-w-[80vw]"
        initial={{ opacity: 0, y: 20 }}
        animate={phase >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
        transition={{ duration: 0.9, delay: 0.15 }}
      >
        Healing first. <span className="text-primary">Paperwork last.</span>
      </motion.h2>

      <div className="grid grid-cols-2 gap-6 max-w-[78vw] w-full">
        {PILLARS.map((p, i) => (
          <motion.div
            key={p.title}
            className="p-6 rounded-2xl border border-white/10 bg-[#0F1D30]/70 backdrop-blur-md"
            initial={{ opacity: 0, y: 40 }}
            animate={phase >= i + 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 40 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          >
            <div className={`text-[1.8vw] font-display font-semibold mb-2 ${p.color}`}>{p.title}</div>
            <div className="text-[1.15vw] text-white/70 leading-relaxed">{p.body}</div>
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
}
