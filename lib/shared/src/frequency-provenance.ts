/**
 * Rank window for member-facing surfaces. Per Trustee directive (Task #195),
 * members may only see resonance_library entries with rank in [5, 50].
 * Lower ranks (<5) are reserved for experimental / unranked entries that
 * have not yet been promoted; higher ranks (>50) are de-prioritized
 * archive material.
 */
export const JIMMI_RANK_MIN = 5;
export const JIMMI_RANK_MAX = 50;

export const JIMMI_PT_MASTER_SOURCES = [
  "pt-master-2025",
  "pulsedtech-curated",
  // Task #199 — Jimmi reviewed the post-#195 quarantine and approved the
  // canonical Solfeggio, Schumann, and Tesla 3-6-9 anchor entries as
  // Jimmi-blessed PT Master companions. Original source-tag stems are
  // preserved with a `jimmi-` prefix so provenance remains auditable.
  "jimmi-solfeggio-canonical",
  "jimmi-schumann-canonical",
  "jimmi-tesla-369",
] as const;

export type JimmiPtMasterSource = (typeof JIMMI_PT_MASTER_SOURCES)[number];

export const JIMMI_ATTRIBUTION = "Jimmi PT Master Library 2025" as const;
export const JIMMI_SOURCE_TAG = "jimmi_pt_master_2025" as const;

export function isJimmiSource(source: string | null | undefined): boolean {
  if (!source) return false;
  return (JIMMI_PT_MASTER_SOURCES as readonly string[]).includes(source);
}
