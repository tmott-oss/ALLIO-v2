import { db } from '../db';
import {
  resonanceLibrary,
  resonanceDiscoveryQueue,
  JIMMI_PT_MASTER_SOURCES,
  JIMMI_RANK_MIN,
  JIMMI_RANK_MAX,
  type ResonanceLibraryEntry,
} from '@shared/schema';
import { and, asc, between, eq, ilike, inArray, or, sql } from 'drizzle-orm';

const JIMMI_SOURCES_MUTABLE: string[] = [...JIMMI_PT_MASTER_SOURCES];

export type ResonanceModality =
  | 'modern_plasma'
  | 'schumann'
  | 'tesla'
  | 'solfeggio'
  | 'rife_legacy'
  | 'pemf'
  | 'scalar';

export interface ResonanceLookupOpts {
  category?: string;
  modality?: ResonanceModality;
  search?: string;
  limit?: number;
}

const TERM_TO_CATEGORY: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /lyme|borrelia|babesia|bartonella/i, category: 'infections' },
  { pattern: /candida|fungal|mycotoxin|mold/i, category: 'infections' },
  { pattern: /parasit/i, category: 'parasites' },
  { pattern: /virus|viral|epstein|herpes|cmv|hpv|covid/i, category: 'viral' },
  { pattern: /cancer|oncology|tumor|carcinoma/i, category: 'oncology' },
  { pattern: /detox|heavy metal|chelat/i, category: 'detoxification' },
  { pattern: /sleep|insomnia|circadian/i, category: 'nervous_system' },
  { pattern: /anxiety|depression|stress|nervous|vagal/i, category: 'nervous_system' },
  { pattern: /pain|inflammation|arthritis/i, category: 'musculoskeletal' },
  { pattern: /thyroid|hormone|endocrine/i, category: 'endocrine' },
  { pattern: /grounding|earth|schumann|coherence/i, category: 'wellness' },
  { pattern: /meditation|spiritual|chakra|solfeggio/i, category: 'wellness' },
];

export function inferCategoryFromTerm(term: string): string | undefined {
  for (const { pattern, category } of TERM_TO_CATEGORY) {
    if (pattern.test(term)) return category;
  }
  return undefined;
}

/**
 * Returns library entries matching the lookup, RANK-ORDERED.
 * Lower rank = higher priority (modern_plasma=5 < schumann=15 < tesla=18 <
 * solfeggio=25-30 < rife_legacy=50). This ensures the protocol generator
 * tries Jimmi's curated/modern entries before falling back to legacy Rife.
 */
export async function lookupResonanceLibrary(
  opts: ResonanceLookupOpts,
): Promise<ResonanceLibraryEntry[]> {
  // Jimmi PT Master Library 2025 only — Trustee directive #195.
  // Member surfaces additionally restrict to the rank window [5, 50].
  const filters: any[] = [
    inArray(resonanceLibrary.source, JIMMI_SOURCES_MUTABLE),
    between(resonanceLibrary.rank, JIMMI_RANK_MIN, JIMMI_RANK_MAX),
  ];
  if (opts.category) filters.push(eq(resonanceLibrary.category, opts.category));
  if (opts.modality) filters.push(eq(resonanceLibrary.modality, opts.modality));
  if (opts.search) {
    const q = `%${opts.search}%`;
    filters.push(
      or(
        ilike(resonanceLibrary.title, q),
        ilike(resonanceLibrary.description, q),
        ilike(resonanceLibrary.rationale, q),
      ),
    );
  }

  const where = filters.length ? and(...filters) : undefined;
  const limit = opts.limit ?? 25;

  const rows = await db
    .select()
    .from(resonanceLibrary)
    .where(where as any)
    .orderBy(asc(resonanceLibrary.rank), asc(resonanceLibrary.title))
    .limit(limit);

  return rows;
}

/**
 * Best-match lookup for protocol assembly. Tries (in order):
 *   1. modern_plasma entries matching the term
 *   2. category-inferred entries across all modalities
 *   3. fallback: any entry whose title matches the term
 * Returns at most `limit` entries, rank-ordered.
 */
export async function findBestResonanceMatches(
  term: string,
  limit: number = 5,
): Promise<ResonanceLibraryEntry[]> {
  const category = inferCategoryFromTerm(term);
  const candidates: ResonanceLibraryEntry[] = [];
  const seen = new Set<string>();

  const push = (rows: ResonanceLibraryEntry[]) => {
    for (const r of rows) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        candidates.push(r);
      }
    }
  };

  // 1. modern plasma entries (rank 5)
  push(await lookupResonanceLibrary({ modality: 'modern_plasma', search: term, limit }));
  if (candidates.length >= limit) return candidates.slice(0, limit);

  // 2. inferred-category lookup
  if (category) {
    push(await lookupResonanceLibrary({ category, limit: limit * 2 }));
  }
  if (candidates.length >= limit) return candidates.slice(0, limit);

  // 3. fallback: title/description text search across full library
  push(await lookupResonanceLibrary({ search: term, limit }));

  return candidates.slice(0, limit);
}

/**
 * RESONANCE Discovery Mode — when no library entry covers a target,
 * RESONANCE proposes a candidate frequency set into resonance_discovery_queue
 * for Trustee review. Approved entries get promoted into resonance_library.
 */
export interface DiscoveryProposal {
  targetCondition: string;
  targetMechanism?: string;
  proposedFrequenciesHz: number[];
  modality: ResonanceModality;
  waveform: string;
  rationale: string;
  confidence?: number;
  proposedBy?: string;
}

export async function proposeToDiscoveryQueue(p: DiscoveryProposal): Promise<string> {
  // Check duplicate before inserting (avoid queue spam)
  const existing = await db
    .select({ id: resonanceDiscoveryQueue.id })
    .from(resonanceDiscoveryQueue)
    .where(
      and(
        eq(resonanceDiscoveryQueue.targetCondition, p.targetCondition),
        eq(resonanceDiscoveryQueue.status, 'pending'),
      ),
    )
    .limit(1);

  if (existing.length > 0) return existing[0].id;

  const [row] = await db
    .insert(resonanceDiscoveryQueue)
    .values({
      targetCondition: p.targetCondition,
      targetMechanism: p.targetMechanism,
      proposedFrequenciesHz: p.proposedFrequenciesHz,
      modality: p.modality,
      waveform: p.waveform,
      rationale: p.rationale,
      confidence: p.confidence ?? 0.5,
      proposedBy: p.proposedBy ?? 'RESONANCE',
      status: 'pending',
    })
    .returning({ id: resonanceDiscoveryQueue.id });

  return row.id;
}

/**
 * Convenience: discover-or-return. If the library already covers the term,
 * returns the matches; otherwise files a discovery proposal and returns [].
 */
export async function lookupOrDiscover(
  term: string,
  buildProposal: () => DiscoveryProposal | null,
): Promise<{ matches: ResonanceLibraryEntry[]; proposalId?: string }> {
  const matches = await findBestResonanceMatches(term, 5);
  if (matches.length > 0) return { matches };

  const proposal = buildProposal();
  if (!proposal) return { matches: [] };

  const proposalId = await proposeToDiscoveryQueue(proposal);
  return { matches: [], proposalId };
}
