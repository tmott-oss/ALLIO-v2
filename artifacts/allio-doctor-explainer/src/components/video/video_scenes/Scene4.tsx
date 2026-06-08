import { motion, AnimatePresence } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';

type Vignette = {
  id: string;
  badge: string;
  title: string;
  caption: string;
  duration: number;
  render: () => ReactNode;
};

function MockChrome({ url, children, accent = 'text-primary' }: { url: string; children: ReactNode; accent?: string }) {
  return (
    <motion.div
      className="w-[58vw] h-[44vh] rounded-2xl border border-white/10 bg-[#0F1D30]/90 backdrop-blur-md overflow-hidden shadow-2xl"
      initial={{ opacity: 0, y: 30, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -20, scale: 0.98 }}
      transition={{ duration: 0.6, ease: 'easeOut' }}
    >
      <div className="flex items-center gap-2 px-4 py-2 border-b border-white/10 bg-black/30">
        <div className="w-2.5 h-2.5 rounded-full bg-red-400/60" />
        <div className="w-2.5 h-2.5 rounded-full bg-yellow-400/60" />
        <div className="w-2.5 h-2.5 rounded-full bg-green-400/60" />
        <div className={`ml-4 text-[0.85vw] font-mono ${accent}`}>{url}</div>
      </div>
      <div className="p-6 w-full h-[calc(100%-2.25rem)]">{children}</div>
    </motion.div>
  );
}

function StepBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="mb-3">
      <div className="flex justify-between text-[0.85vw] mb-1">
        <span className="text-white/70">{label}</span>
        <span className="text-white/90">{value}%</span>
      </div>
      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
        <motion.div
          className={`h-full ${color}`}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 1.4, ease: 'easeOut' }}
        />
      </div>
    </div>
  );
}

const VIGNETTES: Vignette[] = [
  {
    id: 'sso',
    badge: 'Step 01 · Sign in',
    title: 'One Allio identity',
    caption: 'Unified SSO across the doctor console, PMA tools and Peptide Library.',
    duration: 4500,
    render: () => (
      <MockChrome url="https://allio.health/sign-in" accent="text-primary">
        <div className="flex flex-col items-center justify-center h-full gap-4">
          <div className="text-[1.4vw] font-display text-white/90">Welcome back, Dr. Chen</div>
          <div className="w-[28vw] flex flex-col gap-3">
            <div className="px-4 py-3 rounded-lg bg-white/5 border border-white/10 text-[1vw] text-white/70">dr.chen@allio.health</div>
            <div className="px-4 py-3 rounded-lg bg-white/5 border border-white/10 text-[1vw] text-white/40">••••••••••••</div>
            <motion.div
              className="px-4 py-3 rounded-lg bg-primary text-bg-dark text-[1vw] font-semibold text-center"
              animate={{ boxShadow: ['0 0 0px #00D4AA', '0 0 28px #00D4AA', '0 0 0px #00D4AA'] }}
              transition={{ duration: 2, repeat: Infinity }}
            >
              Continue to console →
            </motion.div>
          </div>
          <div className="text-[0.85vw] text-white/40">SSO bridges: Allio · FFPMA · Peptide Console</div>
        </div>
      </MockChrome>
    ),
  },
  {
    id: 'intake',
    badge: 'Step 02 · Intake',
    title: 'HIPPOCRATES reads the chart',
    caption: 'Member intake runs through the HIPPOCRATES pattern engine to surface root-cause vectors.',
    duration: 5500,
    render: () => (
      <MockChrome url="https://allio.health/intake/M-4471" accent="text-primary">
        <div className="grid grid-cols-2 gap-6 h-full">
          <div>
            <div className="text-[1vw] text-white/60 mb-2">Member M-4471 · Annette G.</div>
            <div className="space-y-2 text-[0.9vw] text-white/80">
              <div>• Fatigue 9 mo · cortisol slope ↘</div>
              <div>• ANA equivocal · CRP 8.2</div>
              <div>• Gut: zonulin elevated</div>
              <div>• Heavy-metal panel pending</div>
            </div>
          </div>
          <div className="rounded-xl bg-black/40 border border-primary/30 p-4">
            <div className="text-[0.95vw] text-primary mb-2 tracking-wide">HIPPOCRATES · root-cause vectors</div>
            <StepBar label="HPA axis dysregulation" value={82} color="bg-primary" />
            <StepBar label="Gut permeability" value={67} color="bg-accent" />
            <StepBar label="Chronic infection load" value={41} color="bg-yellow-300" />
          </div>
        </div>
      </MockChrome>
    ),
  },
  {
    id: 'vision',
    badge: 'Step 03 · Vision AI',
    title: 'Labs in, insight out',
    caption: 'Drop a PDF or live-blood image — Vision AI extracts markers and flags outliers.',
    duration: 5500,
    render: () => (
      <MockChrome url="https://allio.health/vision/upload" accent="text-accent">
        <div className="grid grid-cols-2 gap-6 h-full">
          <motion.div
            className="rounded-xl border-2 border-dashed border-accent/50 flex flex-col items-center justify-center text-center p-4"
            animate={{ borderColor: ['rgba(255,215,0,0.5)', 'rgba(0,212,170,0.8)', 'rgba(255,215,0,0.5)'] }}
            transition={{ duration: 2.5, repeat: Infinity }}
          >
            <div className="text-[1.1vw] text-white/80 mb-1">labs_2026-05.pdf</div>
            <div className="text-[0.85vw] text-white/50">2.4 MB · 14 markers detected</div>
            <div className="mt-3 w-full h-1 rounded-full bg-white/10 overflow-hidden">
              <motion.div className="h-full bg-accent" initial={{ width: 0 }} animate={{ width: '100%' }} transition={{ duration: 3 }} />
            </div>
          </motion.div>
          <div>
            <div className="text-[0.95vw] text-accent mb-2 tracking-wide">Vision AI · extracted</div>
            <div className="grid grid-cols-2 gap-2 text-[0.85vw]">
              {[
                ['Ferritin', '18 ng/mL', 'low'],
                ['Vit D', '22 ng/mL', 'low'],
                ['TSH', '3.9', 'mid'],
                ['Free T3', '2.1', 'low'],
                ['hs-CRP', '8.2', 'high'],
                ['HbA1c', '5.4', 'ok'],
              ].map(([k, v, tag]) => (
                <div key={k} className="px-3 py-2 rounded-md bg-white/5 border border-white/10">
                  <div className="text-white/60">{k}</div>
                  <div className="text-white/90 font-mono">{v}</div>
                  <div className={`text-[0.7vw] uppercase ${tag === 'high' || tag === 'low' ? 'text-accent' : 'text-white/40'}`}>{tag}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </MockChrome>
    ),
  },
  {
    id: 'drformula',
    badge: 'Step 04 · DR. FORMULA',
    title: '90-day 5R protocol in <60s',
    caption: 'DR. FORMULA composes a personalised protocol — Remove · Replace · Reinoculate · Repair · Rebalance.',
    duration: 6000,
    render: () => (
      <MockChrome url="https://allio.health/dr-formula/M-4471" accent="text-primary">
        <div className="h-full flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div className="text-[1.1vw] font-display text-white/90">Protocol draft · M-4471</div>
            <motion.div
              className="px-3 py-1 rounded-full bg-primary/20 border border-primary/50 text-primary text-[0.8vw] font-mono"
              animate={{ opacity: [0.6, 1, 0.6] }}
              transition={{ duration: 1.4, repeat: Infinity }}
            >
              generating…
            </motion.div>
          </div>
          <div className="grid grid-cols-5 gap-2 flex-1">
            {[
              ['Remove', 'gluten · seed oils'],
              ['Replace', 'HCl · enzymes'],
              ['Reinoculate', 'L. plantarum'],
              ['Repair', 'L-glutamine · zinc-carnosine'],
              ['Rebalance', 'adaptogens · sleep'],
            ].map(([r, body], i) => (
              <motion.div
                key={r}
                className="rounded-lg border border-white/10 bg-white/5 p-3"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 + i * 0.5, duration: 0.5 }}
              >
                <div className="text-[0.95vw] text-primary font-semibold mb-1">{r}</div>
                <div className="text-[0.8vw] text-white/70 leading-snug">{body}</div>
              </motion.div>
            ))}
          </div>
          <div className="mt-3 text-[0.85vw] text-white/50">Pulled from FFPMA catalog · 14 SKUs · 90-day cycle</div>
        </div>
      </MockChrome>
    ),
  },
  {
    id: 'filing',
    badge: 'Step 05 · PMA Filing Manager',
    title: 'SignNow + state addendums, automated',
    caption: 'PMA Filing Manager bundles the membership contract, dispatches SignNow, and attaches the right state addendum.',
    duration: 6000,
    render: () => (
      <MockChrome url="https://allio.health/pma-filing/M-4471" accent="text-accent">
        <div className="grid grid-cols-2 gap-6 h-full">
          <div className="rounded-xl bg-black/40 border border-white/10 p-4">
            <div className="text-[0.95vw] text-white/60 mb-2">Membership packet</div>
            <div className="space-y-2 text-[0.9vw]">
              <div className="flex justify-between"><span className="text-white/80">FFPMA membership contract</span><span className="text-primary">ready</span></div>
              <div className="flex justify-between"><span className="text-white/80">State addendum · CA</span><span className="text-primary">auto-attached</span></div>
              <div className="flex justify-between"><span className="text-white/80">HIPAA waiver</span><span className="text-primary">included</span></div>
              <div className="flex justify-between"><span className="text-white/80">Telehealth consent</span><span className="text-primary">included</span></div>
            </div>
          </div>
          <div className="rounded-xl bg-black/40 border border-accent/40 p-4 flex flex-col">
            <div className="text-[0.95vw] text-accent mb-2 tracking-wide">SignNow · envelope #SN-9931</div>
            <div className="flex-1 space-y-2 text-[0.85vw]">
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-primary" /> Drafted · 0.4s</div>
              <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full bg-primary" /> Sent to dr.chen@allio.health</div>
              <motion.div
                className="flex items-center gap-2"
                animate={{ opacity: [0.4, 1, 0.4] }}
                transition={{ duration: 1.5, repeat: Infinity }}
              >
                <div className="w-2 h-2 rounded-full bg-accent" /> Awaiting member signature
              </motion.div>
              <div className="flex items-center gap-2 text-white/40"><div className="w-2 h-2 rounded-full bg-white/30" /> Auto-file to Google Drive</div>
            </div>
            <div className="mt-3 text-[0.75vw] text-white/40">State addendum matrix · 50 states · refreshed weekly</div>
          </div>
        </div>
      </MockChrome>
    ),
  },
  {
    id: 'queue',
    badge: 'Step 06 · Protocol Queue',
    title: 'Trustee review → Google Slides delivery',
    caption: 'Protocols land in the queue, Trustee reviews, then a branded Google Slides deck ships to the member.',
    duration: 5500,
    render: () => (
      <MockChrome url="https://allio.health/protocol-queue" accent="text-primary">
        <div className="grid grid-cols-3 gap-4 h-full">
          {[
            { col: 'Drafted', items: ['M-4471 · Annette G.', 'M-4488 · Marcus T.'], color: 'border-white/20' },
            { col: 'Trustee review', items: ['M-4465 · Priya K.'], color: 'border-accent/50' },
            { col: 'Delivered · Slides', items: ['M-4452 · J. Lee', 'M-4438 · S. Park'], color: 'border-primary/60' },
          ].map((col) => (
            <div key={col.col} className={`rounded-xl border ${col.color} bg-black/30 p-3`}>
              <div className="text-[0.85vw] uppercase tracking-wider text-white/60 mb-2">{col.col}</div>
              <div className="space-y-2">
                {col.items.map((it, i) => (
                  <motion.div
                    key={it}
                    className="px-3 py-2 rounded-md bg-white/5 border border-white/10 text-[0.85vw] text-white/85"
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.3 + i * 0.25 }}
                  >
                    {it}
                  </motion.div>
                ))}
              </div>
              {col.col === 'Delivered · Slides' && (
                <motion.div
                  className="mt-3 text-[0.75vw] text-primary"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ duration: 1.6, repeat: Infinity }}
                >
                  → Google Slides shared with member
                </motion.div>
              )}
            </div>
          ))}
        </div>
      </MockChrome>
    ),
  },
];

export function Scene4() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let elapsed = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    VIGNETTES.forEach((v, i) => {
      if (i === 0) return;
      elapsed += VIGNETTES[i - 1].duration;
      timers.push(setTimeout(() => !cancelled && setIndex(i), elapsed));
    });
    return () => {
      cancelled = true;
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  const active = VIGNETTES[index];

  return (
    <motion.div
      className="absolute inset-0 z-10 flex flex-col items-center pt-12 px-12 pb-[14vh]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.8 }}
    >
      <motion.h2
        className="text-[2.6vw] font-display font-bold text-center mb-2"
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
      >
        A doctor's day in <span className="text-primary">Allio</span>
      </motion.h2>
      <div className="text-[1vw] tracking-[0.3em] uppercase text-white/50 mb-6">{active.badge}</div>

      <div className="relative flex-1 w-full flex items-start justify-center">
        <AnimatePresence mode="wait">
          <motion.div key={active.id} className="flex flex-col items-center gap-4">
            {active.render()}
            <div className="max-w-[58vw] text-center">
              <div className="text-[1.4vw] font-display text-white/90">{active.title}</div>
              <div className="text-[1vw] text-white/60 mt-1">{active.caption}</div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="flex gap-2 mt-4 mb-6">
        {VIGNETTES.map((v, i) => (
          <div
            key={v.id}
            className={`h-1.5 rounded-full transition-all duration-500 ${
              i === index ? 'w-12 bg-primary' : i < index ? 'w-6 bg-white/40' : 'w-6 bg-white/15'
            }`}
          />
        ))}
      </div>
    </motion.div>
  );
}
