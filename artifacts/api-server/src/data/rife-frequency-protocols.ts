/**
 * DEPRECATED — Quarantined under Trustee directive (Task #195).
 *
 * The legacy hard-coded RIFE_FREQUENCY_PROTOCOLS list has been removed.
 * Member-facing surfaces (frequency-library, plasma-device, pulsedtech-kb,
 * Rife protocol cards) must source frequencies exclusively from the
 * resonance_library rows tagged as Jimmi's PT Master Library 2025
 * (source IN ('pt-master-2025','pulsedtech-curated')).
 *
 * Only the type contract and ancillary safety/category metadata remain so
 * existing imports continue to compile. The protocol array is intentionally
 * empty; non-Jimmi sources are NOT permitted to leak back in.
 */
export interface RifeProtocol {
  id: string;
  conditionName: string;
  category: "infectious" | "chronic" | "detox_cellular_repair";
  categoryLabel: string;
  frequencyRange: string;
  primaryFrequencies: number[];
  mechanism: string;
  treatmentDuration: string;
  sessionsPerWeek: number;
  equipment: string[];
  safetyProtocols: string[];
  contraindications: string[];
  notes: string;
  researchBasis: string;
  tags: string[];
}

export const RIFE_FREQUENCY_PROTOCOLS: RifeProtocol[] = [];

export const RIFE_SAFETY_GUIDELINES = {
  generalSafety: [
    "Only use frequencies sourced from Jimmi's PT Master Library 2025 (resonance_library entries tagged source='pt-master-2025' or 'pulsedtech-curated').",
    "Always maintain minimum 12 inches distance from a plasma tube while energized.",
    "Start with shorter sessions and lower intensity. Hydrate before and after.",
    "Monitor for Herxheimer reactions (fatigue, headache, joint pain) and allow recovery between sessions.",
    "Calibrate the PulsedTech P3V4 device per the manufacturer's service manual before each session block.",
  ],
  universalContraindications: [
    "Pregnancy",
    "Active cardiac pacemakers or implanted electronic devices",
    "Epilepsy or seizure disorders",
    "Active cancer therapy without supervising clinician approval",
    "Acute infection with high fever",
  ],
  herxheimerReaction: {
    description:
      "A temporary worsening of symptoms (headache, fatigue, body aches) caused by rapid pathogen die-off. Usually resolves within 24–72 hours with hydration and rest.",
    management: [
      "Hydrate aggressively with mineral-rich water.",
      "Reduce session frequency until symptoms subside.",
      "Add binders (activated charcoal, zeolite) per practitioner guidance.",
      "Rest and avoid strenuous activity.",
      "Contact your supervising clinician if symptoms persist beyond 72 hours.",
    ],
  },
  equipmentGuidelines: {
    plasmaDevices:
      "PulsedTech P3V4 only. Argon/helium noble-gas tube. Maintain 12–18 inches from the body. Other plasma generators (Spooky2, RF clones) are not endorsed.",
    contactDevices:
      "Use only Jimmi-approved electrode pads and audio interfaces. Never bypass the published intensity caps.",
    pemfDevices:
      "PEMF coils may be used as adjuncts for grounding/recovery, but the resonance schedule must still come from the PT Master Library.",
  },
} as const;

export const RIFE_CATEGORY_INFO = {
  infectious: {
    label: "Infectious",
    description:
      "Bacterial, fungal, viral, and parasitic targets covered by Jimmi's PT Master Library.",
    icon: "shield",
  },
  chronic: {
    label: "Chronic",
    description:
      "Long-standing inflammatory, autoimmune, or terrain-imbalance protocols from the PT Master Library.",
    icon: "heart",
  },
  detox_cellular_repair: {
    label: "Detox & Cellular Repair",
    description:
      "Detoxification, lymphatic drainage, and cellular regeneration entries from the PT Master Library.",
    icon: "sparkles",
  },
} as const;
