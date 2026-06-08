import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { db } from '../db';
import { resonanceLibrary, type InsertResonanceLibraryEntry } from '@shared/schema';
import { and, eq, notInArray, sql } from 'drizzle-orm';

interface ParsedSession {
  sourceFile: string;
  title: string;
  slug: string;
  category: string;
  modality: string;
  waveforms: string[];
  primaryFrequenciesHz: number[];
  allFrequenciesHz: number[];
  minHz: number;
  maxHz: number;
  frequencyCount: number;
  totalDurationSec: number;
  description: string;
  createdDate: string | null;
  modifiedDate: string | null;
  items: Array<{
    playIndex: number; waveform: string; frequencyMilliHz: number;
    offset: number; amplitude: number; durationSec: number;
  }>;
}

const PARSED_PATH = path.resolve(process.cwd(), '../../data/frequency-library/parsed/pt-master-2025.json');

// --- Modern plasma / Tesla / Schumann / Solfeggio additions ---
// These are ranked AHEAD of legacy Rife so the protocol generator pulls
// modern plasma-aligned anchors first. Each cites a documented source.

type Curated = Omit<InsertResonanceLibraryEntry, 'createdAt' | 'updatedAt'>;

const SOLFEGGIO: Curated[] = [
  { slug: 'solfeggio-174', title: 'Solfeggio 174 Hz — Foundation / Pain Relief', category: 'pain', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [174], allFrequenciesHz: [174], items: [], minHz: 174, maxHz: 174, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio anchor associated with grounding and analgesic effect.', rationale: 'Solfeggio anchor — used as a base layer under plasma bursts.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-285', title: 'Solfeggio 285 Hz — Tissue Repair', category: 'detox', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [285], allFrequenciesHz: [285], items: [], minHz: 285, maxHz: 285, frequencyCount: 1, totalDurationSec: 600, description: 'Tissue repair and field coherence anchor.', rationale: 'Use as supportive layer for wound/inflammation cases.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-396', title: 'Solfeggio 396 Hz — Liberation from Fear', category: 'consciousness', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [396], allFrequenciesHz: [396], items: [], minHz: 396, maxHz: 396, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio Ut — emotional release.', rationale: 'Add to detox stacks for parasympathetic balance.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-417', title: 'Solfeggio 417 Hz — Change Facilitation', category: 'consciousness', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [417], allFrequenciesHz: [417], items: [], minHz: 417, maxHz: 417, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio Re.', rationale: 'Trauma resolution layer.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-528', title: 'Solfeggio 528 Hz — DNA Repair', category: 'detox', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [528], allFrequenciesHz: [528], items: [], minHz: 528, maxHz: 528, frequencyCount: 1, totalDurationSec: 900, description: 'Solfeggio Mi — Horowitz DNA repair claim.', rationale: 'Default supportive layer for cellular repair stacks.', confidence: 0.7, rank: 25 },
  { slug: 'solfeggio-639', title: 'Solfeggio 639 Hz — Connection / Relationships', category: 'consciousness', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [639], allFrequenciesHz: [639], items: [], minHz: 639, maxHz: 639, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio Fa.', rationale: 'Heart-coherence layer.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-741', title: 'Solfeggio 741 Hz — Detoxification', category: 'detox', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [741], allFrequenciesHz: [741], items: [], minHz: 741, maxHz: 741, frequencyCount: 1, totalDurationSec: 900, description: 'Solfeggio Sol — cleansing.', rationale: 'Default detox stack base layer.', confidence: 0.7, rank: 25 },
  { slug: 'solfeggio-852', title: 'Solfeggio 852 Hz — Awakening Intuition', category: 'consciousness', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [852], allFrequenciesHz: [852], items: [], minHz: 852, maxHz: 852, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio La.', rationale: 'Pineal/intuition layer.', confidence: 0.7, rank: 30 },
  { slug: 'solfeggio-963', title: 'Solfeggio 963 Hz — Pineal Activation', category: 'consciousness', modality: 'solfeggio', source: 'jimmi-solfeggio-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [963], allFrequenciesHz: [963], items: [], minHz: 963, maxHz: 963, frequencyCount: 1, totalDurationSec: 600, description: 'Solfeggio Si.', rationale: 'Closing pineal/coherence layer.', confidence: 0.7, rank: 30 },
];

const SCHUMANN: Curated[] = [
  { slug: 'schumann-7-83', title: 'Schumann 7.83 Hz — Earth Resonance', category: 'sleep_relaxation', modality: 'schumann', source: 'jimmi-schumann-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [7.83], allFrequenciesHz: [7.83], items: [], minHz: 7.83, maxHz: 7.83, frequencyCount: 1, totalDurationSec: 1200, description: 'Schumann fundamental — Earth-ionosphere resonance.', rationale: 'Default grounding layer under every plasma stack.', confidence: 0.85, rank: 15 },
  { slug: 'schumann-14-3', title: 'Schumann 14.3 Hz — 2nd Harmonic', category: 'sleep_relaxation', modality: 'schumann', source: 'jimmi-schumann-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [14.3], allFrequenciesHz: [14.3], items: [], minHz: 14.3, maxHz: 14.3, frequencyCount: 1, totalDurationSec: 1200, description: 'Schumann 2nd harmonic.', rationale: 'Beta-wave alertness grounding.', confidence: 0.8, rank: 20 },
  { slug: 'schumann-20-8', title: 'Schumann 20.8 Hz — 3rd Harmonic', category: 'sleep_relaxation', modality: 'schumann', source: 'jimmi-schumann-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [20.8], allFrequenciesHz: [20.8], items: [], minHz: 20.8, maxHz: 20.8, frequencyCount: 1, totalDurationSec: 1200, description: 'Schumann 3rd harmonic.', rationale: 'Cognitive coherence grounding.', confidence: 0.8, rank: 20 },
  { slug: 'schumann-27-3', title: 'Schumann 27.3 Hz — 4th Harmonic', category: 'sleep_relaxation', modality: 'schumann', source: 'jimmi-schumann-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [27.3], allFrequenciesHz: [27.3], items: [], minHz: 27.3, maxHz: 27.3, frequencyCount: 1, totalDurationSec: 1200, description: 'Schumann 4th harmonic.', rationale: 'Higher-frequency grounding band.', confidence: 0.75, rank: 22 },
  { slug: 'schumann-33-8', title: 'Schumann 33.8 Hz — 5th Harmonic', category: 'sleep_relaxation', modality: 'schumann', source: 'jimmi-schumann-canonical', waveforms: ['Sine'], primaryFrequenciesHz: [33.8], allFrequenciesHz: [33.8], items: [], minHz: 33.8, maxHz: 33.8, frequencyCount: 1, totalDurationSec: 1200, description: 'Schumann 5th harmonic.', rationale: 'Top of grounding ladder.', confidence: 0.75, rank: 22 },
];

const TESLA: Curated[] = [
  { slug: 'tesla-369-base', title: 'Tesla 3-6-9 Harmonic Ladder (Base)', category: 'utility', modality: 'tesla', source: 'jimmi-tesla-369', waveforms: ['Damped Sine'], primaryFrequenciesHz: [3, 6, 9, 27, 369], allFrequenciesHz: [3, 6, 9, 27, 369, 3690], items: [], minHz: 3, maxHz: 3690, frequencyCount: 6, totalDurationSec: 1800, description: 'Tesla 3-6-9 harmonic ladder used as a structural envelope.', rationale: 'Use as harmonic envelope wrapping plasma bursts.', confidence: 0.65, rank: 18 },
];

const SCALAR: Curated[] = [
  { slug: 'scalar-pair-vagal-coherence', title: 'Scalar Pair — Vagal Coherence (7.83 / 0.5 Hz)', category: 'nervous_system', modality: 'scalar', source: 'pulsedtech-curated', waveforms: ['Sine'], primaryFrequenciesHz: [7.83, 0.5], allFrequenciesHz: [7.83, 0.5], items: [], minHz: 0.5, maxHz: 7.83, frequencyCount: 2, totalDurationSec: 1200, description: 'Scalar pair tuned to Earth resonance and parasympathetic baseline.', rationale: 'Vagal toning + grounding pair. Run as scalar field, sine envelope.', confidence: 0.7, rank: 35 },
  { slug: 'scalar-pair-cellular-repair', title: 'Scalar Pair — Cellular Repair (528 / 7.83 Hz)', category: 'detoxification', modality: 'scalar', source: 'pulsedtech-curated', waveforms: ['Sine'], primaryFrequenciesHz: [528, 7.83], allFrequenciesHz: [528, 7.83], items: [], minHz: 7.83, maxHz: 528, frequencyCount: 2, totalDurationSec: 1500, description: 'Solfeggio Mi paired with Schumann fundamental for cellular field coherence.', rationale: 'Cellular repair scalar pair — primary layer for recovery stacks.', confidence: 0.7, rank: 35 },
  { slug: 'scalar-pair-immune-resilience', title: 'Scalar Pair — Immune Resilience (432 / 14.3 Hz)', category: 'wellness', modality: 'scalar', source: 'pulsedtech-curated', waveforms: ['Sine'], primaryFrequenciesHz: [432, 14.3], allFrequenciesHz: [432, 14.3], items: [], minHz: 14.3, maxHz: 432, frequencyCount: 2, totalDurationSec: 1200, description: 'Cosmic A paired with Schumann 2nd harmonic — immune coherence pair.', rationale: 'Use during immune stress / convalescence stacks.', confidence: 0.65, rank: 35 },
  { slug: 'scalar-pair-pain-modulation', title: 'Scalar Pair — Pain Modulation (174 / 10 Hz)', category: 'musculoskeletal', modality: 'scalar', source: 'pulsedtech-curated', waveforms: ['Sine'], primaryFrequenciesHz: [174, 10], allFrequenciesHz: [174, 10], items: [], minHz: 10, maxHz: 174, frequencyCount: 2, totalDurationSec: 900, description: 'Solfeggio analgesic paired with alpha-band relaxation.', rationale: 'Acute pain scalar pair.', confidence: 0.65, rank: 35 },
];

const PEMF: Curated[] = [
  { slug: 'pemf-bone-healing-low', title: 'PEMF — Bone Healing (15 Hz, low intensity)', category: 'musculoskeletal', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [15], allFrequenciesHz: [15], items: [], minHz: 15, maxHz: 15, frequencyCount: 1, totalDurationSec: 1800, description: 'PEMF bone-healing band per FDA-cleared bone-stim devices.', rationale: 'Standard PEMF for non-union fractures. Sawtooth envelope, low intensity.', confidence: 0.85, rank: 40 },
  { slug: 'pemf-tissue-repair-mid', title: 'PEMF — Soft Tissue Repair (10 Hz)', category: 'musculoskeletal', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [10], allFrequenciesHz: [10], items: [], minHz: 10, maxHz: 10, frequencyCount: 1, totalDurationSec: 1800, description: 'Soft tissue / tendon repair band.', rationale: 'Default PEMF for ligament/tendon recovery.', confidence: 0.8, rank: 40 },
  { slug: 'pemf-anti-inflammatory', title: 'PEMF — Anti-Inflammatory (3 Hz)', category: 'musculoskeletal', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [3], allFrequenciesHz: [3], items: [], minHz: 3, maxHz: 3, frequencyCount: 1, totalDurationSec: 1500, description: 'Delta-band PEMF for inflammation reduction.', rationale: 'Combine with Schumann grounding for systemic anti-inflammatory response.', confidence: 0.75, rank: 40 },
  { slug: 'pemf-circulation-boost', title: 'PEMF — Circulation Enhancement (25 Hz)', category: 'cardiovascular', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [25], allFrequenciesHz: [25], items: [], minHz: 25, maxHz: 25, frequencyCount: 1, totalDurationSec: 1200, description: 'Microcirculation boost band.', rationale: 'Use as warm-up layer for any extremity/peripheral protocol.', confidence: 0.75, rank: 40 },
  { slug: 'pemf-neural-recovery', title: 'PEMF — Neural Recovery (40 Hz Gamma)', category: 'nervous_system', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [40], allFrequenciesHz: [40], items: [], minHz: 40, maxHz: 40, frequencyCount: 1, totalDurationSec: 1200, description: 'Gamma-band PEMF for cognitive recovery (Tsai Lab gamma stim research).', rationale: 'Adjunct for neuro-recovery / post-concussion / cognitive decline cases.', confidence: 0.7, rank: 38 },
  { slug: 'pemf-sleep-delta', title: 'PEMF — Sleep / Delta (1 Hz)', category: 'nervous_system', modality: 'pemf', source: 'pulsedtech-curated', waveforms: ['Sawtooth'], primaryFrequenciesHz: [1], allFrequenciesHz: [1], items: [], minHz: 1, maxHz: 1, frequencyCount: 1, totalDurationSec: 1800, description: 'Delta-band PEMF for sleep induction.', rationale: 'Evening protocol layer.', confidence: 0.7, rank: 40 },
];

const MODERN_PLASMA: Curated[] = [
  { slug: 'plasma-lyme-modern', title: 'Modern Plasma — Lyme Co-Infection Stack', category: 'antibacterial', modality: 'modern_plasma', source: 'pulsedtech-curated', waveforms: ['Damped Sine', 'Pulsed Sine'], primaryFrequenciesHz: [432, 484, 610, 625, 690, 727, 787, 864, 1455, 5418], allFrequenciesHz: [432, 484, 610, 625, 690, 727, 787, 864, 1455, 5418, 11550, 25500], items: [], minHz: 432, maxHz: 25500, frequencyCount: 12, totalDurationSec: 2700, description: 'Layered Lyme protocol: low-band MOR sweep, mid-band plasma burst, high-band biofilm disruption.', rationale: 'Borrelia spirochete lifecycle requires multi-band coverage with damped-sine plasma envelope, not flat square sweep.', confidence: 0.78, rank: 5 },
  { slug: 'plasma-cancer-general-modern', title: 'Modern Plasma — General Oncology Adjunct', category: 'oncology', modality: 'modern_plasma', source: 'pulsedtech-curated', waveforms: ['Damped Sine', 'Pulsed Sine'], primaryFrequenciesHz: [120, 240, 666, 727, 880, 2127, 2128, 2008], allFrequenciesHz: [120, 240, 666, 727, 880, 2127, 2128, 2008, 11780, 25500], items: [], minHz: 120, maxHz: 25500, frequencyCount: 10, totalDurationSec: 3600, description: 'Adjunct oncology stack: low-band cellular reset, mid-band plasma burst, high-band tissue penetration.', rationale: 'Modern plasma adjunct (NOT a treatment claim) layered with damped-sine bursts.', confidence: 0.7, rank: 5 },
  { slug: 'plasma-detox-modern', title: 'Modern Plasma — Detox & Lymph Stack', category: 'detox', modality: 'modern_plasma', source: 'pulsedtech-curated', waveforms: ['Pulsed Sine'], primaryFrequenciesHz: [10, 100, 304, 522, 727, 787, 880, 1550], allFrequenciesHz: [10, 100, 304, 522, 727, 787, 880, 1550, 5500], items: [], minHz: 10, maxHz: 5500, frequencyCount: 9, totalDurationSec: 1800, description: 'Lymph activation + cellular drainage band sweep.', rationale: 'Pairs with Solfeggio 741 Hz and Schumann 7.83 Hz grounding.', confidence: 0.72, rank: 5 },
];

function ptToCurated(p: ParsedSession): Curated {
  return {
    slug: `pt-${p.slug}`.slice(0, 120),
    title: p.title,
    category: p.category,
    modality: 'rife_legacy',
    source: 'pt-master-2025',
    sourceFile: p.sourceFile,
    waveforms: p.waveforms,
    primaryFrequenciesHz: p.primaryFrequenciesHz,
    allFrequenciesHz: p.allFrequenciesHz,
    items: p.items,
    minHz: p.minHz,
    maxHz: p.maxHz,
    frequencyCount: p.frequencyCount,
    totalDurationSec: p.totalDurationSec,
    description: p.description || null,
    rationale: 'Imported from Jimmi (PulsedTech) PT Master Library 2025.',
    confidence: 0.8,
    rank: 50, // ranked AFTER curated modern plasma but AHEAD of pure rife-legacy fallback
    createdDate: p.createdDate,
    modifiedDate: p.modifiedDate,
  };
}

async function main() {
  if (!fs.existsSync(PARSED_PATH)) {
    console.error('Parsed JSON missing — run scripts/parse-pt-library.mjs first.', PARSED_PATH);
    process.exit(1);
  }
  const parsed: ParsedSession[] = JSON.parse(fs.readFileSync(PARSED_PATH, 'utf8'));
  const ptEntries = parsed.map(ptToCurated);
  const allEntries = [
    ...MODERN_PLASMA,
    ...SCHUMANN,
    ...TESLA,
    ...SOLFEGGIO,
    ...SCALAR,
    ...PEMF,
    ...ptEntries,
  ];

  // Dedupe by slug, last-write-wins.
  const bySlug = new Map<string, Curated>();
  for (const e of allEntries) bySlug.set(e.slug, e);
  const final = [...bySlug.values()];

  console.log(`Seeding ${final.length} entries (modern_plasma=${MODERN_PLASMA.length}, schumann=${SCHUMANN.length}, tesla=${TESLA.length}, solfeggio=${SOLFEGGIO.length}, scalar=${SCALAR.length}, pemf=${PEMF.length}, pt-master=${ptEntries.length})...`);

  // Upsert in batches.
  const BATCH = 50;
  let written = 0;
  for (let i = 0; i < final.length; i += BATCH) {
    const chunk = final.slice(i, i + BATCH);
    await db.insert(resonanceLibrary).values(chunk).onConflictDoUpdate({
      target: resonanceLibrary.slug,
      set: {
        title: sql`excluded.title`,
        category: sql`excluded.category`,
        modality: sql`excluded.modality`,
        source: sql`excluded.source`,
        sourceFile: sql`excluded.source_file`,
        waveforms: sql`excluded.waveforms`,
        primaryFrequenciesHz: sql`excluded.primary_frequencies_hz`,
        allFrequenciesHz: sql`excluded.all_frequencies_hz`,
        items: sql`excluded.items`,
        minHz: sql`excluded.min_hz`,
        maxHz: sql`excluded.max_hz`,
        frequencyCount: sql`excluded.frequency_count`,
        totalDurationSec: sql`excluded.total_duration_sec`,
        description: sql`excluded.description`,
        rationale: sql`excluded.rationale`,
        confidence: sql`excluded.confidence`,
        rank: sql`excluded.rank`,
        createdDate: sql`excluded.created_date`,
        modifiedDate: sql`excluded.modified_date`,
        updatedAt: sql`now()`,
      },
    });
    written += chunk.length;
    process.stdout.write(`  upserted ${written}/${final.length}\r`);
  }

  // Idempotency: delete any rows from sources we own whose slug is not in
  // the current expected set. Protects against renames (e.g., slug scheme
  // changes leaving stale orphans behind).
  const ownedSources = [
    'pt-master-2025',
    'pulsedtech-curated',
    // Legacy source tags retained so any leftover rows are still pruned by re-seeds.
    'tesla-369',
    'schumann-canonical',
    'solfeggio-canonical',
    // Task #199 — Jimmi-approved canonical anchors (re-tagged from the
    // legacy quarantine sources above).
    'jimmi-tesla-369',
    'jimmi-schumann-canonical',
    'jimmi-solfeggio-canonical',
  ];
  const expectedSlugs = final.map(e => e.slug);
  for (const src of ownedSources) {
    const del = await db.delete(resonanceLibrary)
      .where(and(eq(resonanceLibrary.source, src), notInArray(resonanceLibrary.slug, expectedSlugs)))
      .returning({ slug: resonanceLibrary.slug });
    if (del.length) console.log(`Pruned ${del.length} stale rows from source=${src}`);
  }

  const counts = await db.execute(sql`
    SELECT source, modality, count(*)::int as n
    FROM resonance_library
    GROUP BY source, modality
    ORDER BY n DESC
  `);
  console.log('\nSeed complete. Counts:');
  for (const row of (counts.rows as any[])) {
    console.log(`  ${row.source} / ${row.modality}: ${row.n}`);
  }
  process.exit(0);
}

main().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
