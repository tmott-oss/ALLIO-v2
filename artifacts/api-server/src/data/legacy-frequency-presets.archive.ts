/**
 * ARCHIVE — Legacy seed presets quarantined under Trustee directive (Task #195).
 *
 * These hardcoded Solfeggio / Rife / Schumann / binaural / brainwave presets
 * were originally seeded into the `frequencies` table by HELIX/ORACLE/HIPPOCRATES
 * agents. They are NOT of confirmed Jimmi PT Master Library 2025 provenance and
 * therefore must NEVER be served to members or seeded into any user-facing
 * surface.
 *
 * This file exists only as a historical record so the Trustee reconciliation
 * report can name what was removed. It is intentionally not exported from any
 * index, not imported by any route, service, or UI module, and not referenced
 * by `frequency-generator.ts`.
 *
 * If you need to re-introduce any of these entries, the correct path is to
 * insert them into `resonance_library` with `source = 'pt-master-2025'` (or
 * `pulsedtech-curated`) under explicit Jimmi sign-off, and then add a row to
 * `resonance_discovery_queue` with the approval note.
 */

import type { FrequencyPreset } from "../services/frequency-generator";

export const LEGACY_FREQUENCY_PRESETS_ARCHIVE: ReadonlyArray<FrequencyPreset> = [
  { title: "396 Hz - Liberation", description: "The 396 Hz Solfeggio frequency helps liberate guilt and fear, turning grief into joy and creating a solid foundation for transformation.", frequencyHz: 396, category: "solfeggio", purpose: "Liberation from guilt and fear, grounding", sourceAgent: "HELIX", tags: ["solfeggio", "liberation", "grounding", "emotional-healing"], isFeatured: true },
  { title: "417 Hz - Facilitating Change", description: "The 417 Hz frequency clears destructive influences of past events, facilitates change, and undoes negative situations.", frequencyHz: 417, category: "solfeggio", purpose: "Facilitating change and undoing situations", sourceAgent: "HELIX", tags: ["solfeggio", "change", "cleansing", "transformation"], isFeatured: false },
  { title: "432 Hz - Universal Harmony", description: "432 Hz is known as Verdi's A, said to be mathematically consistent with the universe.", frequencyHz: 432, category: "healing", purpose: "Universal harmony and natural resonance", sourceAgent: "ORACLE", tags: ["harmony", "calm", "natural-tuning", "meditation"], isFeatured: true },
  { title: "528 Hz - DNA Repair (Love Frequency)", description: "Known as the 'Love Frequency' or 'Miracle Tone,' 528 Hz is associated with DNA repair, cellular healing, and heart activation.", frequencyHz: 528, category: "dna_repair", purpose: "DNA repair, cellular healing, heart activation", sourceAgent: "HELIX", tags: ["solfeggio", "dna-repair", "love-frequency", "miracle-tone", "cellular-healing"], isFeatured: true },
  { title: "639 Hz - Connection & Relationships", description: "The 639 Hz frequency enhances communication, understanding, tolerance, and love.", frequencyHz: 639, category: "solfeggio", purpose: "Harmonizing relationships and connection", sourceAgent: "HELIX", tags: ["solfeggio", "connection", "relationships", "harmony", "communication"], isFeatured: true },
  { title: "741 Hz - Detoxification", description: "741 Hz cleanses cells from toxins, promotes expression, and helps solve problems.", frequencyHz: 741, category: "solfeggio", purpose: "Cellular detoxification and problem solving", sourceAgent: "HELIX", tags: ["solfeggio", "detox", "cleansing", "expression", "intuition"], isFeatured: false },
  { title: "852 Hz - Spiritual Intuition", description: "852 Hz raises awareness and returns to spiritual order.", frequencyHz: 852, category: "solfeggio", purpose: "Spiritual intuition and awareness", sourceAgent: "HELIX", tags: ["solfeggio", "intuition", "spiritual", "awareness", "third-eye"], isFeatured: false },
  { title: "963 Hz - Divine Connection", description: "The 963 Hz frequency awakens the pineal gland and connects to higher consciousness.", frequencyHz: 963, category: "solfeggio", purpose: "Pineal gland activation and divine connection", sourceAgent: "ORACLE", tags: ["solfeggio", "divine", "pineal-gland", "higher-consciousness"], isFeatured: false },
  { title: "7.83 Hz - Schumann Resonance", description: "The Earth's natural electromagnetic frequency.", frequencyHz: 7.83, category: "schumann", purpose: "Grounding, Earth resonance, natural balance", sourceAgent: "ORACLE", tags: ["schumann", "earth-frequency", "grounding", "natural-rhythm", "balance"], isFeatured: true },
  { title: "174 Hz - Pain Relief Foundation", description: "The lowest Solfeggio frequency, 174 Hz acts as a natural anesthetic.", frequencyHz: 174, category: "pain_relief", purpose: "Natural pain relief and energy foundation", sourceAgent: "HIPPOCRATES", tags: ["solfeggio", "pain-relief", "anesthetic", "foundation"], isFeatured: true },
  { title: "285 Hz - Cellular Regeneration", description: "285 Hz influences energy fields and sends a message to restructure damaged organs and tissue.", frequencyHz: 285, category: "healing", purpose: "Cellular regeneration and tissue repair", sourceAgent: "HIPPOCRATES", tags: ["regeneration", "cellular", "tissue-repair", "healing"], isFeatured: false },
  { title: "Rife 20 Hz - General Vitality", description: "Dr. Royal Rife's research frequency for general vitality and wellness support.", frequencyHz: 20, category: "rife", purpose: "General vitality and wellness", sourceAgent: "HIPPOCRATES", tags: ["rife", "vitality", "wellness", "foundational"], isFeatured: false },
  { title: "Rife 727 Hz - Immune Support", description: "One of Dr. Royal Rife's most well-known frequencies, historically associated with immune system support.", frequencyHz: 727, category: "rife", purpose: "Immune system support", sourceAgent: "HIPPOCRATES", tags: ["rife", "immune-support", "pathogen", "classic-rife"], isFeatured: true },
  { title: "Rife 787 Hz - Detox & Cleanse", description: "A core Rife frequency used in many protocols for detoxification.", frequencyHz: 787, category: "rife", purpose: "Systemic detoxification", sourceAgent: "HIPPOCRATES", tags: ["rife", "detox", "cleansing", "systemic"], isFeatured: false },
  { title: "Rife 880 Hz - Pathogen Disruption", description: "A classic Rife frequency associated with disrupting harmful organisms.", frequencyHz: 880, category: "rife", purpose: "Pathogen frequency disruption", sourceAgent: "HIPPOCRATES", tags: ["rife", "pathogen", "disruption", "classic"], isFeatured: false },
  { title: "40 Hz - Gamma Brain Wave", description: "40 Hz gamma frequency stimulates cognitive function, memory consolidation, and neural synchronization.", frequencyHz: 40, category: "longevity", purpose: "Cognitive enhancement and neural protection", sourceAgent: "ORACLE", tags: ["gamma", "cognitive", "brain-wave", "memory", "neuroprotection"], isFeatured: true },
  { title: "10 Hz - Alpha Relaxation", description: "10 Hz alpha brainwave frequency promotes deep relaxation, stress relief, and meditative states.", frequencyHz: 10, category: "relaxation", purpose: "Deep relaxation and stress relief", sourceAgent: "ORACLE", tags: ["alpha", "relaxation", "meditation", "stress-relief", "brain-wave"], isFeatured: true },
  { title: "111 Hz - Cell Regeneration", description: "111 Hz promotes cell rejuvenation and regeneration. Ancient temples were acoustically tuned to this frequency.", frequencyHz: 111, category: "healing", purpose: "Cell rejuvenation and regeneration", sourceAgent: "HELIX", tags: ["regeneration", "ancient", "healing", "temple-frequency"], isFeatured: false },
  { title: "Binaural 4 Hz - Deep Meditation (Delta)", description: "A 4 Hz delta binaural beat induces deep meditation and restorative sleep states.", frequencyHz: 4, category: "binaural", purpose: "Deep meditation and restorative sleep", sourceAgent: "ORACLE", tags: ["binaural", "delta", "meditation", "sleep", "deep-rest"], isFeatured: false },
  { title: "Binaural 6 Hz - Theta Healing", description: "6 Hz theta binaural beat supports deep healing, creative visualization, and subconscious reprogramming.", frequencyHz: 6, category: "binaural", purpose: "Deep healing and subconscious work", sourceAgent: "ORACLE", tags: ["binaural", "theta", "healing", "visualization", "subconscious"], isFeatured: false },
];
