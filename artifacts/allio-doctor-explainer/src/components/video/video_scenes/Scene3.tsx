import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { DNAHelix3D } from './DNAHelix3D';

export function Scene3() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 1000),
      setTimeout(() => setPhase(2), 5000),
      setTimeout(() => setPhase(3), 9000),
      setTimeout(() => setPhase(4), 14000),
      setTimeout(() => setPhase(5), 23000)
    ];
    return () => timers.forEach(t => clearTimeout(t));
  }, []);

  return (
    <motion.div 
      className="absolute inset-0 z-10 flex items-center justify-center"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.2, transition: { duration: 1.5 } }}
      transition={{ duration: 2, ease: "easeOut" }}
    >
      {/* Real Three.js DNA double-helix — Allio's central motif */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-80">
        <div className="w-[70vw] h-[70vh]">
          <DNAHelix3D />
        </div>
      </div>

      <div className="relative z-10 text-center">
        <motion.p
          className="text-[2vw] font-display text-primary tracking-[0.2em] uppercase mb-4"
          initial={{ opacity: 0, y: -20 }}
          animate={phase >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }}
        >
          Meet the Network
        </motion.p>
        
        <motion.h1
          className="text-[8vw] font-display font-bold leading-none mb-12"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={phase >= 2 ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.9 }}
          transition={{ duration: 1.5, type: "spring", bounce: 0.4 }}
        >
          ALLIO
        </motion.h1>

        <div className="flex gap-8 justify-center">
          <motion.div
            className="p-8 bg-[#0F1D30]/80 border border-primary/30 rounded-2xl backdrop-blur-md"
            initial={{ opacity: 0, x: -50 }}
            animate={phase >= 3 ? { opacity: 1, x: 0 } : { opacity: 0, x: -50 }}
            transition={{ duration: 1 }}
          >
            <div className="text-[4vw] font-display font-bold text-primary">7</div>
            <div className="text-[1.5vw] text-white/70">Divisions</div>
          </motion.div>

          <motion.div
            className="p-8 bg-[#0F1D30]/80 border border-accent/30 rounded-2xl backdrop-blur-md"
            initial={{ opacity: 0, x: 50 }}
            animate={phase >= 4 ? { opacity: 1, x: 0 } : { opacity: 0, x: 50 }}
            transition={{ duration: 1 }}
          >
            <div className="text-[4vw] font-display font-bold text-accent">48</div>
            <div className="text-[1.5vw] text-white/70">AI Agents</div>
          </motion.div>
        </div>
      </div>
    </motion.div>
  );
}