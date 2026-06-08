type WaveformType = "sine" | "square" | "triangle" | "sawtooth";

interface GenerateToneOptions {
  frequencyHz: number;
  durationSeconds: number;
  waveformType: WaveformType;
  sampleRate?: number;
  amplitude?: number;
}

interface GeneratedTone {
  audioBase64: string;
  format: string;
  frequencyHz: number;
  durationSeconds: number;
  waveformType: string;
  sampleRate: number;
}

function generateWaveformSample(type: WaveformType, phase: number): number {
  switch (type) {
    case "sine":
      return Math.sin(2 * Math.PI * phase);
    case "square":
      return phase < 0.5 ? 1 : -1;
    case "triangle":
      return phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
    case "sawtooth":
      return 2 * phase - 1;
    default:
      return Math.sin(2 * Math.PI * phase);
  }
}

export function generateToneWav(options: GenerateToneOptions): GeneratedTone {
  const {
    frequencyHz,
    durationSeconds,
    waveformType,
    sampleRate = 44100,
    amplitude = 0.8,
  } = options;

  const numSamples = Math.floor(sampleRate * durationSeconds);
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = numSamples * blockAlign;
  const fileSize = 36 + dataSize;

  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(fileSize, 4);
  buffer.write("WAVE", 8);

  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);

  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  const maxVal = 32767;
  for (let i = 0; i < numSamples; i++) {
    const phase = (i * frequencyHz / sampleRate) % 1;
    let sample = generateWaveformSample(waveformType, phase) * amplitude;

    const fadeInSamples = Math.min(sampleRate * 0.05, numSamples * 0.1);
    const fadeOutSamples = Math.min(sampleRate * 0.05, numSamples * 0.1);
    if (i < fadeInSamples) {
      sample *= i / fadeInSamples;
    } else if (i > numSamples - fadeOutSamples) {
      sample *= (numSamples - i) / fadeOutSamples;
    }

    const intSample = Math.max(-maxVal, Math.min(maxVal, Math.round(sample * maxVal)));
    buffer.writeInt16LE(intSample, 44 + i * 2);
  }

  return {
    audioBase64: buffer.toString("base64"),
    format: "audio/wav",
    frequencyHz,
    durationSeconds,
    waveformType,
    sampleRate,
  };
}

export interface FrequencyPreset {
  title: string;
  description: string;
  frequencyHz: number;
  category: string;
  purpose: string;
  sourceAgent: string;
  tags: string[];
  isFeatured: boolean;
}

/**
 * DEPRECATED — Quarantined under Trustee directive (Task #195).
 *
 * Member-facing frequency surfaces must source entries exclusively from
 * the resonance_library rows tagged as Jimmi's PT Master Library 2025
 * (source IN ('pt-master-2025','pulsedtech-curated')). The legacy
 * Solfeggio / Rife / Schumann / binaural presets seeded into the
 * `frequencies` table are no longer of confirmed Jimmi provenance, so
 * the seed list is empty. The /api/frequencies/seed endpoint remains
 * for compatibility but is now a no-op for presets.
 */
export const FREQUENCY_PRESETS: FrequencyPreset[] = [];

export const CATEGORY_SEED_DATA = [
  { name: "Healing", slug: "healing", description: "General healing and wellness frequencies", icon: "heart", sortOrder: 1 },
  { name: "Longevity", slug: "longevity", description: "Anti-aging and longevity-promoting frequencies", icon: "hourglass", sortOrder: 2 },
  { name: "DNA Repair", slug: "dna_repair", description: "Frequencies associated with cellular and DNA repair", icon: "dna", sortOrder: 3 },
  { name: "Pain Relief", slug: "pain_relief", description: "Natural pain relief and analgesic frequencies", icon: "shield", sortOrder: 4 },
  { name: "Relaxation", slug: "relaxation", description: "Stress relief and relaxation frequencies", icon: "leaf", sortOrder: 5 },
  { name: "Solfeggio", slug: "solfeggio", description: "Ancient Solfeggio scale healing frequencies", icon: "music", sortOrder: 6 },
  { name: "Rife", slug: "rife", description: "Dr. Royal Rife research frequencies", icon: "zap", sortOrder: 7 },
  { name: "Binaural", slug: "binaural", description: "Binaural beat frequencies for brainwave entrainment", icon: "headphones", sortOrder: 8 },
  { name: "Schumann", slug: "schumann", description: "Earth resonance and Schumann frequencies", icon: "globe", sortOrder: 9 },
  { name: "Custom", slug: "custom", description: "Custom frequencies created by agents or members", icon: "sparkles", sortOrder: 10 },
];
