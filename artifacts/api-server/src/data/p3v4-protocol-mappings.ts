import { RIFE_FREQUENCY_PROTOCOLS } from "./rife-frequency-protocols";
import {
  findBestResonanceMatches,
  proposeToDiscoveryQueue,
  inferCategoryFromTerm,
  type ResonanceModality,
} from "../services/resonance-library-service";
import { db } from "../db";
import {
  resonanceLibrary,
  JIMMI_PT_MASTER_SOURCES,
  JIMMI_RANK_MIN,
  JIMMI_RANK_MAX,
  type ResonanceLibraryEntry,
} from "@shared/schema";
import { and, asc, between, inArray } from "drizzle-orm";

const JIMMI_SOURCES_MUTABLE: string[] = [...JIMMI_PT_MASTER_SOURCES];

export type P3V4Waveform =
  | "square"
  | "sine"
  | "triangle"
  | "sawtooth"
  | "damped_sine"
  | "pulsed_sine";

export interface P3V4FrequencyStep {
  frequencyHz: number;
  durationSeconds: number;
  waveform: P3V4Waveform;
  intensity: number;
  restBetweenSeconds: number;
  envelope?: "burst" | "sweep" | "steady";
}

export interface P3V4ProtocolMapping {
  rifeProtocolId: string;
  conditionName: string;
  deviceModel: string;
  frequencySequence: P3V4FrequencyStep[];
  totalDurationMinutes: number;
  sessionNotes: string;
  connectionMethod: "audio_output" | "direct_control";
  outputFormat: "wav_tone" | "frequency_list";
  source?: "resonance_library" | "rife_legacy";
  resonanceLibrarySlug?: string;
  resonanceLibraryRank?: number;
}

/**
 * Per-modality default waveform & envelope. Keeps each device family
 * playing its native signal shape rather than forcing every protocol
 * into a square wave (the legacy MOR sweep convention).
 */
function defaultsForModality(modality: string): { waveform: P3V4Waveform; envelope: "burst" | "sweep" | "steady" } {
  switch (modality) {
    case "modern_plasma":
      return { waveform: "damped_sine", envelope: "burst" };
    case "schumann":
      return { waveform: "sine", envelope: "steady" };
    case "tesla":
      return { waveform: "pulsed_sine", envelope: "burst" };
    case "solfeggio":
      return { waveform: "sine", envelope: "steady" };
    case "pemf":
      return { waveform: "sawtooth", envelope: "steady" };
    case "scalar":
      return { waveform: "sine", envelope: "steady" };
    case "rife_legacy":
    default:
      return { waveform: "square", envelope: "sweep" };
  }
}

function intensityForFreq(freqHz: number): number {
  if (freqHz > 5000) return 40;
  if (freqHz > 1000) return 60;
  return 80;
}

/**
 * NEW PRIMARY PATH: Build a P3V4 mapping from a resonance_library entry.
 * Uses per-modality default waveform (damped_sine for plasma bursts, sine
 * for grounding tones, square only for legacy MOR sweeps).
 */
export function mappingFromResonanceEntry(entry: ResonanceLibraryEntry): P3V4ProtocolMapping {
  const { waveform, envelope } = defaultsForModality(entry.modality);

  // If the library entry has structured items (PT-master format with
  // per-step waveform/duration), use them directly. Otherwise expand
  // primary frequencies with the modality default.
  const frequencySequence: P3V4FrequencyStep[] =
    entry.items && entry.items.length > 0
      ? entry.items.map((it) => {
          const freqHz = it.frequencyMilliHz / 1000;
          const ptWaveform = (it.waveform || "").toLowerCase();
          const mappedWaveform: P3V4Waveform =
            ptWaveform === "sine" ? "sine"
            : ptWaveform === "square" ? "square"
            : ptWaveform === "triangle" ? "triangle"
            : ptWaveform === "sawtooth" ? "sawtooth"
            : waveform;
          return {
            frequencyHz: freqHz,
            durationSeconds: Math.max(30, Math.round(it.durationSec || 180)),
            waveform: mappedWaveform,
            intensity: intensityForFreq(freqHz),
            restBetweenSeconds: 5,
            envelope,
          };
        })
      : entry.primaryFrequenciesHz.map((freq) => ({
          frequencyHz: freq,
          durationSeconds: 180,
          waveform,
          intensity: intensityForFreq(freq),
          restBetweenSeconds: 10,
          envelope,
        }));

  const totalSeconds = frequencySequence.reduce(
    (sum, step) => sum + step.durationSeconds + step.restBetweenSeconds,
    0,
  );

  return {
    rifeProtocolId: entry.slug,
    conditionName: entry.title,
    deviceModel: "P3V4",
    frequencySequence,
    totalDurationMinutes: Math.ceil(totalSeconds / 60),
    sessionNotes: [
      `PulsedTech P3V4 protocol: ${entry.title}`,
      `Modality: ${entry.modality} (rank ${entry.rank})`,
      `Source: ${entry.source}${entry.sourceFile ? ` / ${entry.sourceFile}` : ""}`,
      entry.rationale ? `\nRationale: ${entry.rationale}` : "",
      entry.description ? `\nDescription: ${entry.description}` : "",
      "\nEquipment: Noble gas plasma tube (argon/helium). Maintain 12-18 inches from body.",
    ].filter(Boolean).join("\n"),
    connectionMethod: "audio_output",
    outputFormat: "wav_tone",
    source: "resonance_library",
    resonanceLibrarySlug: entry.slug,
    resonanceLibraryRank: entry.rank,
  };
}

/**
 * LEGACY PATH: Build from the hardcoded RIFE_FREQUENCY_PROTOCOLS list.
 * Kept for backwards compatibility, but new code should prefer
 * `mappingFromResonanceEntry` via `generateP3V4MappingForTerm`.
 */
export function generateP3V4Mapping(rifeProtocolId: string): P3V4ProtocolMapping | null {
  // Legacy in-code RIFE_FREQUENCY_PROTOCOLS list is now empty under Trustee
  // directive (#195). This path is preserved only for any legacy IDs that
  // happen to be re-introduced; in practice it returns null and callers
  // fall through to mappingFromResonanceEntry.
  const protocol = RIFE_FREQUENCY_PROTOCOLS.find(p => p.id === rifeProtocolId);
  if (!protocol) return null;

  const { waveform, envelope } = defaultsForModality("rife_legacy");
  const frequencySequence: P3V4FrequencyStep[] = protocol.primaryFrequencies.map(freq => ({
    frequencyHz: freq,
    durationSeconds: 180,
    waveform,
    intensity: intensityForFreq(freq),
    restBetweenSeconds: 10,
    envelope,
  }));

  const totalSeconds = frequencySequence.reduce(
    (sum, step) => sum + step.durationSeconds + step.restBetweenSeconds,
    0,
  );

  return {
    rifeProtocolId: protocol.id,
    conditionName: protocol.conditionName,
    deviceModel: "P3V4",
    frequencySequence,
    totalDurationMinutes: Math.ceil(totalSeconds / 60),
    sessionNotes: `PulsedTech P3V4 Plasma Protocol for ${protocol.conditionName}.\n\nMechanism: ${protocol.mechanism}\n\nEquipment: Noble gas plasma tube (argon/helium). Maintain 12-18 inches from body.\n\nSafety: ${protocol.safetyProtocols.join("; ")}`,
    connectionMethod: "audio_output",
    outputFormat: "wav_tone",
    source: "rife_legacy",
  };
}

/**
 * Re-ranked entry point for protocol assembly. Tries the resonance library
 * first (modern_plasma > schumann > tesla > solfeggio > pemf > scalar >
 * rife_legacy), and only falls back to the in-code RIFE list if no DB
 * entry matches.
 *
 * If neither the library nor the legacy list covers the term, files a
 * discovery-mode proposal into resonance_discovery_queue for Trustee
 * review (RESONANCE never fabricates a protocol — it proposes and waits).
 */
export async function generateP3V4MappingForTerm(
  term: string,
): Promise<P3V4ProtocolMapping | null> {
  const matches = await findBestResonanceMatches(term, 1);
  if (matches.length > 0) {
    return mappingFromResonanceEntry(matches[0]);
  }

  // Fallback to legacy in-code list
  const legacy = RIFE_FREQUENCY_PROTOCOLS.find(
    p => p.conditionName.toLowerCase().includes(term.toLowerCase()) ||
         p.id.toLowerCase().includes(term.toLowerCase()),
  );
  if (legacy) return generateP3V4Mapping(legacy.id);

  // No library hit AND no legacy hit — file a discovery proposal so the
  // Trustee can review and (if approved) promote it into the library.
  // We deliberately return null rather than fabricating a stack from
  // memory: the calling protocol assembler must surface the gap.
  await proposeToDiscoveryQueue({
    targetCondition: term,
    targetMechanism: inferCategoryFromTerm(term),
    proposedFrequenciesHz: [], // RESONANCE will populate after Trustee approval / via LLM enrichment
    modality: 'modern_plasma' as ResonanceModality,
    waveform: 'damped_sine',
    rationale: `Auto-discovery: no resonance_library entry or RIFE legacy entry matched term "${term}". Pending Trustee review and frequency-set proposal from RESONANCE.`,
    confidence: 0.0,
    proposedBy: 'P3V4_GENERATOR',
  }).catch(err => {
    console.warn(`[P3V4] Discovery queue write failed for "${term}":`, err.message);
  });

  return null;
}

/**
 * Returns every P3V4 protocol mapping the device can run, sourced
 * EXCLUSIVELY from Jimmi's PT Master Library 2025
 * (resonance_library rows where source IN ('pt-master-2025','pulsedtech-curated')).
 *
 * Async because it now reads from the database instead of the deprecated
 * hardcoded RIFE_FREQUENCY_PROTOCOLS list (Trustee directive #195).
 */
export async function getAllP3V4Mappings(): Promise<P3V4ProtocolMapping[]> {
  const rows = await db
    .select()
    .from(resonanceLibrary)
    .where(and(
      inArray(resonanceLibrary.source, JIMMI_SOURCES_MUTABLE),
      between(resonanceLibrary.rank, JIMMI_RANK_MIN, JIMMI_RANK_MAX),
    ))
    .orderBy(asc(resonanceLibrary.rank), asc(resonanceLibrary.title))
    .limit(500);
  return rows.map(mappingFromResonanceEntry);
}

export const P3V4_DEVICE_SPECS = {
  manufacturer: "PulsedTech Research",
  model: "P3V4",
  website: "https://www.pulsedtechresearch.com/",
  type: "Pulsed Plasma Generator",
  gasType: "Argon/Helium Noble Gas",
  frequencyRange: { min: 1, max: 10000000 },
  waveforms: ["square", "sine", "triangle", "sawtooth", "damped_sine", "pulsed_sine"],
  connectionMethods: [
    {
      type: "audio_output",
      description: "Standard audio output via 3.5mm or USB audio interface. The P3V4 accepts audio-frequency signals which modulate the plasma tube output.",
      setup: "Connect audio output from computer to P3V4 audio input. Set output device in Frequency Library to the P3V4 audio interface.",
    },
    {
      type: "manual",
      description: "Manual frequency entry on the P3V4 control panel. Use the protocol frequency list as a reference.",
      setup: "Read frequencies from the protocol and enter them manually on the P3V4 keypad.",
    },
  ],
  safetyGuidelines: [
    "Always maintain minimum 12 inches distance from plasma tube",
    "Do not operate near sensitive electronic equipment or pacemakers",
    "Ensure proper ventilation in treatment room",
    "Never touch the plasma tube while energized",
    "Start with lower intensity settings for first-time users",
    "Monitor for Herxheimer reactions after sessions",
    "Keep a treatment log for every session",
    "Calibrate device per manufacturer instructions before each session block",
  ],
  maintenanceSchedule: {
    daily: "Inspect plasma tube for cracks or discoloration before use",
    weekly: "Clean contacts and check cable connections",
    monthly: "Run calibration test sequence and verify frequency accuracy",
    quarterly: "Full system diagnostic per PulsedTech service manual",
  },
};
