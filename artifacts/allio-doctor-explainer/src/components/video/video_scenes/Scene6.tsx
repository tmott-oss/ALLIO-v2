import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

export function Scene6() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 500),
      setTimeout(() => setPhase(2), 2400),
      setTimeout(() => setPhase(3), 4500),
      setTimeout(() => setPhase(4), 6500),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <motion.div
      className="absolute inset-0 z-10 flex items-center justify-center bg-bg-dark"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 1 }}
    >
      {/* Concentric healing-frequency rings */}
      <motion.div
        className="absolute inset-0 flex items-center justify-center pointer-events-none"
        initial={{ opacity: 0 }}
        animate={phase >= 1 ? { opacity: 1 } : { opacity: 0 }}
        transition={{ duration: 1.2 }}
      >
        {[0, 1, 2, 3].map((i) => (
          <motion.div
            key={i}
            className="absolute rounded-full border border-primary/30"
            style={{ width: `${30 + i * 20}vmin`, height: `${30 + i * 20}vmin` }}
            animate={{ scale: [1, 1.08, 1], opacity: [0.4, 0.15, 0.4] }}
            transition={{ duration: 4, repeat: Infinity, delay: i * 0.6, ease: 'easeInOut' }}
          />
        ))}
      </motion.div>

      <div className="relative z-10 text-center px-12">
        <motion.p
          className="text-[1.6vw] tracking-[0.4em] uppercase text-primary mb-6"
          initial={{ opacity: 0, y: -20 }}
          animate={phase >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }}
          transition={{ duration: 0.9 }}
        >
          The Forgotten Formula PMA
        </motion.p>
        <motion.h1
          className="text-[11vw] font-display font-black tracking-tight leading-none mb-8"
          initial={{ opacity: 0, y: 60, scale: 0.92 }}
          animate={phase >= 2 ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 60, scale: 0.92 }}
          transition={{ duration: 1.4, type: 'spring', bounce: 0.32 }}
        >
          ALLIO
        </motion.h1>
        <motion.p
          className="text-[2.2vw] font-light text-white/85 tracking-[0.25em] uppercase mb-10"
          initial={{ opacity: 0, y: 20 }}
          animate={phase >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
          transition={{ duration: 1 }}
        >
          Join the Network
        </motion.p>
        <motion.div
          className="inline-flex items-center gap-3 px-10 py-4 rounded-full border border-accent/60 text-accent text-[1.6vw] font-medium tracking-wide"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={phase >= 4 ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
        >
          Apply at <span className="text-white">forgottenformulapma.com</span>
        </motion.div>
      </div>
    </motion.div>
  );
}
