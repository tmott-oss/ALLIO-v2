import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

export function Scene1() {
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 500),
      setTimeout(() => setPhase(2), 3000),
      setTimeout(() => setPhase(3), 6000),
      setTimeout(() => setPhase(4), 9000),
      setTimeout(() => setPhase(5), 13000)
    ];
    return () => timers.forEach(t => clearTimeout(t));
  }, []);

  return (
    <motion.div 
      className="absolute inset-0 flex flex-col items-center justify-center z-10"
      initial={{ opacity: 0, scale: 1.1 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, filter: 'blur(10px)', transition: { duration: 1 } }}
      transition={{ duration: 1.5, ease: "easeOut" }}
    >
      <div className="max-w-6xl w-full px-12 relative">
        <motion.div 
          className="absolute left-0 top-0 w-2 h-32 bg-primary"
          initial={{ scaleY: 0 }}
          animate={phase >= 1 ? { scaleY: 1 } : { scaleY: 0 }}
          transition={{ duration: 0.8, ease: "circOut" }}
        />
        
        <div className="pl-12">
          <motion.h2 
            className="text-[3vw] font-display text-primary uppercase tracking-widest mb-4"
            initial={{ opacity: 0, x: -50 }}
            animate={phase >= 1 ? { opacity: 1, x: 0 } : { opacity: 0, x: -50 }}
            transition={{ duration: 0.8 }}
          >
            The Current Reality
          </motion.h2>

          <div className="space-y-8">
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={phase >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 30 }}
              transition={{ duration: 0.8 }}
              className="flex items-center gap-8"
            >
              <span className="text-[6vw] font-display font-bold text-white leading-none">7 min</span>
              <span className="text-[2vw] text-white/70 max-w-md">Average patient visit in the insurance model.</span>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={phase >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 30 }}
              transition={{ duration: 0.8 }}
              className="flex items-center gap-8"
            >
              <span className="text-[6vw] font-display font-bold text-accent leading-none">63%</span>
              <span className="text-[2vw] text-white/70 max-w-md">Physician burnout rate. Administration over healing.</span>
            </motion.div>
            
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={phase >= 4 ? { opacity: 1, y: 0 } : { opacity: 0, y: 30 }}
              transition={{ duration: 0.8 }}
              className="flex items-center gap-8"
            >
              <span className="text-[4vw] font-display font-bold text-primary leading-none uppercase tracking-tighter">Insurance-driven</span>
              <span className="text-[2vw] text-white/70 max-w-md">Medicine dictated by codes, not outcomes.</span>
            </motion.div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}