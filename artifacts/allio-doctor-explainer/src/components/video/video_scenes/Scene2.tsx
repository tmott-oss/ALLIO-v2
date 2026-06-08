import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

export function Scene2() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 500),
      setTimeout(() => setPhase(2), 4000),
      setTimeout(() => setPhase(3), 8000),
      setTimeout(() => setPhase(4), 13000)
    ];
    return () => timers.forEach(t => clearTimeout(t));
  }, []);

  return (
    <motion.div 
      className="absolute inset-0 flex items-center justify-center z-10"
      initial={{ opacity: 0, y: '20vh' }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: '-20vh', transition: { duration: 1 } }}
      transition={{ duration: 1.5, ease: "circOut" }}
    >
      <div className="text-center w-full px-12">
        <motion.div
          className="w-32 h-32 mx-auto mb-12 rounded-full border-2 border-primary flex items-center justify-center"
          initial={{ scale: 0, rotate: -180 }}
          animate={phase >= 1 ? { scale: 1, rotate: 0 } : { scale: 0, rotate: -180 }}
          transition={{ duration: 1.5, ease: "backOut" }}
        >
          <div className="w-16 h-16 bg-primary rounded-full blur-[10px]" />
        </motion.div>

        <motion.h1 
          className="text-[6vw] font-display font-bold leading-tight mb-8"
          initial={{ opacity: 0, filter: 'blur(20px)' }}
          animate={phase >= 2 ? { opacity: 1, filter: 'blur(0px)' } : { opacity: 0, filter: 'blur(20px)' }}
          transition={{ duration: 1.5 }}
        >
          Healing Over Profits.<br/>
          <span className="text-accent">Nature Over Synthetic.</span>
        </motion.h1>

        <motion.div
          className="inline-block px-8 py-4 bg-white/5 border border-white/10 rounded-2xl backdrop-blur-sm"
          initial={{ opacity: 0, y: 40 }}
          animate={phase >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 40 }}
          transition={{ duration: 1 }}
        >
          <p className="text-[2vw] text-white/80 font-medium">
            Introducing <span className="text-primary font-bold">FFPMA</span>
          </p>
          <p className="text-[1.5vw] text-white/60">The Practice-Freedom Model</p>
        </motion.div>
      </div>
    </motion.div>
  );
}