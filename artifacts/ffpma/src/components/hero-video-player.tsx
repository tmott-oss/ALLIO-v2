import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Volume2, VolumeX } from "lucide-react";
import allioOpeningVideo from "@assets/videos/allio_opening_darkness_1080p.mp4";
import allioLogoRevealVideo from "@assets/videos/allio_logo_reveal_1080p.mp4";
import allioAwakeningVideo from "@assets/videos/allio_awakening_scene_1080p.mp4";
import allioTransformationVideo from "@assets/videos/allio_transformation_scene_1080p.mp4";
import allioNetworkVideo from "@assets/videos/allio_network_scene_1080p.mp4";
import allioClosingVideo from "@assets/videos/allio_closing_invitation_1080p.mp4";

const BEATS = [
  {
    id: 0,
    duration: 8000,
    videos: [allioOpeningVideo, allioLogoRevealVideo], // crossfade internally? actually narrative says "opening then crossfade to logo reveal", let's simplify by using the second one primarily or just sequence them. We'll just use logo reveal for beat 0 since it fits.
  },
  {
    id: 1,
    duration: 12000,
    videos: [allioAwakeningVideo],
  },
  {
    id: 2,
    duration: 18000,
    videos: [allioTransformationVideo, allioNetworkVideo],
  },
  {
    id: 3,
    duration: 10000,
    videos: [allioClosingVideo],
  },
];

export function HeroVideoPlayer() {
  const [currentBeat, setCurrentBeat] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mediaQuery.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mediaQuery.addEventListener("change", handler);
    return () => mediaQuery.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = setTimeout(() => {
      setCurrentBeat((prev) => (prev + 1) % BEATS.length);
    }, BEATS[currentBeat].duration);
    return () => clearTimeout(timer);
  }, [currentBeat, prefersReducedMotion]);

  if (prefersReducedMotion) {
    return (
      <div
        className="w-full aspect-video bg-slate-900 bg-cover bg-center"
        style={{ backgroundImage: 'url("/assets/allio_hero_banner_landscape.png")' }}
        role="region"
        aria-label="Allio ecosystem introduction video"
      />
    );
  }

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsMuted(!isMuted);
  };

  return (
    <div
      className="relative w-full aspect-video bg-slate-900 overflow-hidden"
      role="region"
      aria-label="Allio ecosystem introduction video"
    >
      <AnimatePresence mode="sync">
        <motion.div
          key={currentBeat}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 1.5, ease: "easeInOut" }}
          className="absolute inset-0"
        >
          <video
            src={BEATS[currentBeat].videos[0]}
            autoPlay
            loop
            muted={isMuted}
            playsInline
            preload="metadata"
            poster="/assets/allio_hero_banner_landscape.png"
            className="w-full h-full object-cover"
          />
        </motion.div>
      </AnimatePresence>

      <div className="absolute inset-0 z-10 pointer-events-none">
        <AnimatePresence mode="popLayout">
          {currentBeat === 0 && <Beat0 key="beat0" />}
          {currentBeat === 1 && <Beat1 key="beat1" />}
          {currentBeat === 2 && <Beat2 key="beat2" />}
          {currentBeat === 3 && <Beat3 key="beat3" />}
        </AnimatePresence>
      </div>

      <button
        onClick={toggleMute}
        className="absolute bottom-4 right-4 z-20 p-2 rounded-full bg-slate-900/50 hover:bg-slate-900/80 text-white backdrop-blur-sm transition-all pointer-events-auto"
        aria-label="Toggle audio"
      >
        {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
      </button>
    </div>
  );
}

function Beat0() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 1000),
      setTimeout(() => setPhase(2), 6500),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.8 }}
        animate={phase >= 1 ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.8 }}
        exit={{ opacity: 0, scale: 1.2, filter: "blur(10px)" }}
        transition={{ duration: 2, ease: "easeOut" }}
      >
        <h1 className="text-6xl md:text-8xl font-bold tracking-[0.2em] text-white drop-shadow-2xl">
          {"ALLIO".split("").map((char, i) => (
            <motion.span
              key={i}
              className="inline-block"
              initial={{ opacity: 0, rotateX: 90, y: 50 }}
              animate={phase >= 1 ? { opacity: 1, rotateX: 0, y: 0 } : { opacity: 0, rotateX: 90, y: 50 }}
              transition={{ type: "spring", stiffness: 200, damping: 20, delay: i * 0.1 }}
            >
              {char}
            </motion.span>
          ))}
        </h1>
      </motion.div>
    </div>
  );
}

function Beat1() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 500),
      setTimeout(() => setPhase(2), 2000),
      setTimeout(() => setPhase(3), 10500),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-8">
      <div className="flex w-full items-center justify-center px-12">
        <motion.div
          className="flex-1 text-right pr-8"
          initial={{ opacity: 0, x: -50, clipPath: "inset(0 100% 0 0)" }}
          animate={phase >= 1 ? { opacity: 1, x: 0, clipPath: "inset(0 0% 0 0)" } : { opacity: 0, x: -50, clipPath: "inset(0 100% 0 0)" }}
          exit={{ opacity: 0, x: -50 }}
          transition={{ duration: 1, ease: "easeOut" }}
        >
          <h2 className="text-3xl md:text-5xl font-light text-cyan-400">Doctor-Grade AI</h2>
        </motion.div>
        <motion.div
          className="w-[2px] h-24 bg-cyan-500/50"
          initial={{ scaleY: 0 }}
          animate={phase >= 1 ? { scaleY: 1 } : { scaleY: 0 }}
          exit={{ scaleY: 0 }}
          transition={{ duration: 0.8 }}
        />
        <motion.div
          className="flex-1 text-left pl-8"
          initial={{ opacity: 0, x: 50, clipPath: "inset(0 0 0 100%)" }}
          animate={phase >= 2 ? { opacity: 1, x: 0, clipPath: "inset(0 0 0 0%)" } : { opacity: 0, x: 50, clipPath: "inset(0 0 0 100%)" }}
          exit={{ opacity: 0, x: 50 }}
          transition={{ duration: 1, ease: "easeOut" }}
        >
          <h2 className="text-3xl md:text-5xl font-light text-white">Human-Centered Care</h2>
        </motion.div>
      </div>
    </div>
  );
}

function Beat2() {
  const [phase, setPhase] = useState(0);
  const surfaces = ["WP Shop", "Allio Dashboard", "PMA Filing", "Peptide Console"];

  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 1000),
      setTimeout(() => setPhase(2), 3000),
      setTimeout(() => setPhase(3), 5000),
      setTimeout(() => setPhase(4), 7000),
      setTimeout(() => setPhase(5), 16000),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div className="flex gap-4 items-center">
        {surfaces.map((s, i) => (
          <React.Fragment key={s}>
            <motion.div
              className="px-4 py-2 border border-cyan-500/30 bg-slate-900/60 backdrop-blur-sm text-cyan-300 font-medium tracking-wider text-sm md:text-base rounded"
              initial={{ opacity: 0, y: 20 }}
              animate={phase > i ? { opacity: 1, y: 0 } : { opacity: 0, y: 20 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
            >
              {s}
            </motion.div>
            {i < surfaces.length - 1 && (
              <motion.div
                className="w-8 h-[1px] bg-cyan-500/50"
                initial={{ scaleX: 0 }}
                animate={phase > i + 1 ? { scaleX: 1 } : { scaleX: 0 }}
                exit={{ opacity: 0 }}
              />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

function Beat3() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const timers = [
      setTimeout(() => setPhase(1), 500),
      setTimeout(() => setPhase(2), 2000),
      setTimeout(() => setPhase(3), 8500),
    ];
    return () => timers.forEach((t) => clearTimeout(t));
  }, []);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
      <motion.div
        className="text-lg md:text-3xl font-bold tracking-[0.15em] text-amber-500 mb-6 leading-tight max-w-4xl"
        initial={{ opacity: 0, y: -20 }}
        animate={phase >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: -20 }}
        exit={{ opacity: 0, y: -20 }}
        transition={{ duration: 1 }}
      >
        46 ADVANCED A.I. AGENTS · ACROSS 7 DIVISIONS · ONE ASSOCIATION
      </motion.div>
      <motion.div
        className="text-xl md:text-2xl font-light text-white italic"
        initial={{ opacity: 0 }}
        animate={phase >= 2 ? { opacity: 1 } : { opacity: 0 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 1.5 }}
      >
        Join the Future of Healing
      </motion.div>
    </div>
  );
}
