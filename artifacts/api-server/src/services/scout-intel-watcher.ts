/**
 * SCOUT — AI Industry Intel Watcher (Task #447).
 *
 * SCOUT is the network's forward observer. It pulls AI-industry news from
 * a configurable set of sources, scores each item against a relevance
 * taxonomy (tags mapped to divisions), and for every supra-threshold item
 * emits one `intel.industry.signal` event into `agent_event_log` for
 * OPENCLAW to pull. At the end of a run it rolls up an `intel.industry.digest`
 * event and writes a Sentinel notification so the Trustee dashboard surfaces
 * the day's signal.
 *
 * Hard rules (per the Allio constitution + Task #447):
 *   - SCOUT NEVER auto-acts. It proposes only — every output is an event /
 *     notification the Trustee or OPENCLAW decides on.
 *   - NO in-process scheduler (`setInterval`/`setTimeout` loop). SCOUT runs
 *     only when OPENCLAW enqueues a `run-agent` command for it; the recurring
 *     cadence lives in the OPENCLAW bridge config on the VPS, not here.
 *   - NO hardcoded API keys. Web-search sources (Tavily/Exa via the agent-
 *     tools `infsh` CLI) are gated on availability and degrade gracefully.
 *     OpenAlex/arXiv need no key and are the always-on baseline.
 *
 * The scorer (`scoreItem`) and taxonomy are pure and exported so they can
 * be unit-tested against a golden set with no network or DB.
 */
import { createHash } from 'crypto';
import { spawnSync } from 'child_process';
import {
  IntelTagSchema,
  type IntelTag,
  type SuggestedDivision,
  IntelIndustrySignalPayloadSchema,
  IntelIndustryDigestPayloadSchema,
  type IntelIndustrySignalPayload,
} from '@shared/openclaw-contract';
import { emitEvent } from './agent-event-emitter';
import { searchOpenAlex, searchArxiv } from './research-apis';

// ---------------------------------------------------------------------------
// Relevance taxonomy — the heart of SCOUT. Each tag carries the keyword/
// phrase set that matches it and a weight reflecting how strategically
// important that signal class is to the mission. Editing this table is how
// an operator tunes what SCOUT cares about — no code changes required.
// ---------------------------------------------------------------------------

export interface TaxonomyEntry {
  tag: IntelTag;
  /** Lowercased substrings that, when found, count as a match for this tag. */
  keywords: string[];
  /** Strategic weight (0–1). Drives impactScore and division selection. */
  weight: number;
}

export const RELEVANCE_TAXONOMY: TaxonomyEntry[] = [
  {
    tag: 'video-models',
    weight: 0.85,
    keywords: ['text-to-video', 'text to video', 'video generation', 'video model', 'veo', 'sora', 'runway', 'pika', 'kling', 'seedance', 'wan 2', 'i2v', 'image-to-video'],
  },
  {
    tag: 'image-models',
    weight: 0.7,
    keywords: ['text-to-image', 'image generation', 'image model', 'diffusion model', 'flux', 'midjourney', 'stable diffusion', 'imagen', 'nano banana', 'dall-e', 'dalle'],
  },
  {
    tag: 'audio-models',
    weight: 0.6,
    keywords: ['text-to-speech', 'text to speech', 'voice cloning', 'speech synthesis', 'tts model', 'music generation', 'audio model', 'voice model'],
  },
  {
    tag: 'llm-cost',
    weight: 0.9,
    keywords: ['price cut', 'pricing', 'cost per token', 'cheaper', 'token cost', 'inference cost', 'price drop', 'cost reduction', 'per million tokens', 'discount', 'free tier'],
  },
  {
    tag: 'agent-frameworks',
    weight: 0.95,
    keywords: ['agent framework', 'agentic', 'autonomous agent', 'multi-agent', 'agent orchestration', 'langgraph', 'autogen', 'crewai', 'agent sdk', 'tool use', 'function calling', 'agent runtime'],
  },
  {
    tag: 'embeddings',
    weight: 0.65,
    keywords: ['embedding model', 'embeddings', 'vector search', 'vector database', 'retrieval', 'rag ', 'reranker', 'semantic search'],
  },
  {
    tag: 'mcp',
    weight: 0.9,
    keywords: ['model context protocol', 'mcp server', 'mcp client', ' mcp ', 'mcp spec', 'context protocol'],
  },
  {
    tag: 'infrastructure',
    weight: 0.55,
    keywords: ['gpu', 'h100', 'h200', 'b200', 'tpu', 'inference server', 'serving', 'vllm', 'data center', 'compute cluster', 'accelerator'],
  },
  {
    tag: 'open-weights',
    weight: 0.75,
    keywords: ['open weights', 'open-weight', 'open source model', 'open-source model', 'llama ', 'mistral', 'qwen', 'deepseek', 'gemma', 'apache 2.0 model'],
  },
  {
    tag: 'safety-alignment',
    weight: 0.7,
    keywords: ['ai safety', 'alignment', 'jailbreak', 'red team', 'guardrails', 'model evaluation', 'eval benchmark', 'responsible ai'],
  },
  {
    tag: 'compliance',
    weight: 0.95,
    keywords: ['ai act', 'eu ai act', 'regulation', 'regulatory', 'executive order', 'ftc', 'gdpr', 'compliance', 'data privacy', 'legislation', 'copyright lawsuit', 'liability'],
  },
  {
    tag: 'peptides-regulatory',
    weight: 1.0,
    keywords: ['peptide', 'bpc-157', 'bpc 157', 'tb-500', 'glp-1', 'glp1', 'semaglutide', 'tirzepatide', 'fda', 'compounding', 'research chemical', 'bioregulator', 'dea schedule', 'controlled substance'],
  },
];

/**
 * Tag → division routing. The suggestedDivision on a signal is the division
 * of the highest-weighted matched tag. A single source of truth so the
 * routing stays auditable.
 */
export const TAG_DIVISION_ROUTING: Record<IntelTag, SuggestedDivision> = {
  'video-models': 'marketing',
  'image-models': 'marketing',
  'audio-models': 'marketing',
  'llm-cost': 'financial',
  'agent-frameworks': 'engineering',
  'embeddings': 'engineering',
  'mcp': 'engineering',
  'infrastructure': 'engineering',
  'open-weights': 'engineering',
  'safety-alignment': 'executive',
  'compliance': 'legal',
  'peptides-regulatory': 'legal',
};

/** Minimum impactScore (0–100) for an item to emit a signal. Env-overridable. */
export const DEFAULT_IMPACT_THRESHOLD = 50;

export function getImpactThreshold(): number {
  const raw = process.env.SCOUT_IMPACT_THRESHOLD;
  if (!raw) return DEFAULT_IMPACT_THRESHOLD;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_IMPACT_THRESHOLD;
}

// ---------------------------------------------------------------------------
// Scorer — pure, deterministic, no I/O. Exported for golden-set testing.
// ---------------------------------------------------------------------------

export interface ScorableItem {
  title: string;
  summary?: string;
  /** ISO date string if known — drives a small recency boost. */
  publishedAt?: string;
}

export interface ScoreResult {
  tags: IntelTag[];
  impactScore: number;
  suggestedDivision: SuggestedDivision | null;
  /** Per-tag hit counts, useful for debugging/tests. */
  matches: Partial<Record<IntelTag, number>>;
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    count += 1;
    idx = haystack.indexOf(needle, idx + needle.length);
  }
  return count;
}

/**
 * Score an item against the taxonomy. Returns matched tags (sorted by
 * weighted hits, descending), an impactScore in 0–100, and the suggested
 * division (division of the top-weighted matched tag). Items that match no
 * tag get impactScore 0 and suggestedDivision null.
 */
export function scoreItem(item: ScorableItem): ScoreResult {
  const text = `${item.title ?? ''} ${item.summary ?? ''}`.toLowerCase();
  const matches: Partial<Record<IntelTag, number>> = {};
  const weighted: Array<{ tag: IntelTag; weight: number; hits: number }> = [];

  for (const entry of RELEVANCE_TAXONOMY) {
    let hits = 0;
    for (const kw of entry.keywords) {
      hits += countOccurrences(text, kw.toLowerCase());
    }
    if (hits > 0) {
      matches[entry.tag] = hits;
      weighted.push({ tag: entry.tag, weight: entry.weight, hits });
    }
  }

  if (weighted.length === 0) {
    return { tags: [], impactScore: 0, suggestedDivision: null, matches };
  }

  // Sort by weighted contribution (weight * hit signal) descending so the
  // strongest signal drives division selection and tag ordering.
  weighted.sort((a, b) => b.weight * (1 + Math.log2(1 + b.hits)) - a.weight * (1 + Math.log2(1 + a.hits)));

  const tags = weighted.map((w) => w.tag);
  const top = weighted[0];

  // Impact = top-tag weight (the dominant signal) + a breadth bonus for
  // multiple distinct tags + a frequency bonus (diminishing) + recency.
  const breadthBonus = Math.min(0.2, (weighted.length - 1) * 0.07);
  const totalHits = weighted.reduce((s, w) => s + w.hits, 0);
  const frequencyBonus = Math.min(0.15, Math.log2(1 + totalHits) * 0.05);
  const recencyBonus = recencyBoost(item.publishedAt);

  const raw = top.weight * 0.6 + breadthBonus + frequencyBonus + recencyBonus;
  const impactScore = Math.max(0, Math.min(100, Math.round(raw * 100)));

  return {
    tags,
    impactScore,
    suggestedDivision: TAG_DIVISION_ROUTING[top.tag],
    matches,
  };
}

/** Small recency boost: 0.05 for <48h, 0.02 for <7d, else 0. */
function recencyBoost(publishedAt?: string): number {
  if (!publishedAt) return 0;
  const t = Date.parse(publishedAt);
  if (Number.isNaN(t)) return 0;
  const ageMs = Date.now() - t;
  if (ageMs < 0) return 0.02;
  const days = ageMs / 86_400_000;
  if (days <= 2) return 0.05;
  if (days <= 7) return 0.02;
  return 0;
}

// ---------------------------------------------------------------------------
// Sources — each returns a normalized RawItem[]. All are best-effort: a
// failing source logs and returns [] rather than crashing the run.
// ---------------------------------------------------------------------------

export interface RawItem {
  title: string;
  summary: string;
  url: string;
  source: string;
  publishedAt?: string;
}

/** Topical queries SCOUT scans preprint sources for. Configurable. */
export const PREPRINT_QUERIES: string[] = [
  'large language model agents',
  'text-to-video generation',
  'retrieval augmented generation embeddings',
  'model context protocol tool use',
  'efficient LLM inference cost',
];

async function fetchPreprintSource(
  fn: (q: string, opts?: any) => Promise<{ papers: Array<{ title: string; abstract?: string; url?: string; publicationDate?: string }> }>,
  sourceName: string,
  perQueryLimit: number,
): Promise<RawItem[]> {
  const out: RawItem[] = [];
  for (const query of PREPRINT_QUERIES) {
    try {
      const res = await fn(query, { limit: perQueryLimit });
      for (const p of res.papers ?? []) {
        if (!p.url || !p.title) continue;
        out.push({
          title: p.title,
          summary: (p.abstract ?? '').slice(0, 1000),
          url: p.url,
          source: sourceName,
          publishedAt: p.publicationDate,
        });
      }
    } catch (err) {
      console.warn(`[SCOUT] ${sourceName} query failed ("${query}"):`, (err as Error).message);
    }
  }
  return out;
}

/**
 * Web-search sources via the agent-tools `infsh` CLI (Tavily/Exa). Entirely
 * optional: only runs when SCOUT_ENABLE_WEB_SEARCH=true AND the `infsh`
 * binary is on PATH AND authenticated. No keys are read or stored here —
 * the CLI manages its own auth via `infsh login`. Any failure degrades to
 * an empty list so the preprint baseline always works.
 */
export const WEB_SEARCH_QUERIES: string[] = [
  'latest AI model release this week',
  'AI agent framework announcement',
  'LLM API price change',
  'AI regulation news',
  'peptide FDA regulatory news',
];

function infshAvailable(): boolean {
  if (process.env.SCOUT_ENABLE_WEB_SEARCH !== 'true') return false;
  try {
    const probe = spawnSync('infsh', ['--version'], { encoding: 'utf8', timeout: 5000 });
    return probe.status === 0;
  } catch {
    return false;
  }
}

function runInfshSearch(app: string, query: string): RawItem[] {
  try {
    const res = spawnSync('infsh', ['app', 'run', app, '--input', JSON.stringify({ query })], {
      encoding: 'utf8',
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (res.status !== 0 || !res.stdout) return [];
    const parsed = extractInfshJson(res.stdout);
    if (!parsed) return [];
    const results: any[] = parsed.results ?? parsed.output?.results ?? parsed.data?.results ?? [];
    const items: RawItem[] = [];
    for (const r of results) {
      const url = r.url ?? r.link;
      const title = r.title ?? r.name;
      if (!url || !title) continue;
      items.push({
        title: String(title),
        summary: String(r.content ?? r.snippet ?? r.text ?? '').slice(0, 1000),
        url: String(url),
        source: app.split('/')[0],
        publishedAt: r.published_date ?? r.publishedDate,
      });
    }
    return items;
  } catch (err) {
    console.warn(`[SCOUT] infsh ${app} failed:`, (err as Error).message);
    return [];
  }
}

/** The CLI may print log lines around the JSON; grab the first JSON object. */
function extractInfshJson(stdout: string): any | null {
  const start = stdout.indexOf('{');
  const end = stdout.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function fetchWebSearchSources(): Promise<RawItem[]> {
  if (!infshAvailable()) {
    console.log('[SCOUT] web search disabled or infsh unavailable — using preprint baseline only');
    return [];
  }
  const out: RawItem[] = [];
  for (const q of WEB_SEARCH_QUERIES) {
    out.push(...runInfshSearch('tavily/search-assistant', q));
  }
  return out;
}

/** Collect raw items from every enabled source. */
export async function collectRawItems(): Promise<RawItem[]> {
  const [openalex, arxiv, web] = await Promise.all([
    fetchPreprintSource(searchOpenAlex as any, 'openalex', 5),
    fetchPreprintSource(searchArxiv as any, 'arxiv', 5),
    fetchWebSearchSources(),
  ]);
  return [...web, ...openalex, ...arxiv];
}

// ---------------------------------------------------------------------------
// Run — the executor SCOUT's work-queue rows dispatch to.
// ---------------------------------------------------------------------------

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface ScoutRunResult {
  scanned: number;
  signalsEmitted: number;
  digestEmitted: boolean;
  topTags: IntelTag[];
}

/**
 * Run one SCOUT pass: collect → dedupe → score → emit signals → digest.
 * Idempotent: each signal is keyed on its normalized URL so the same item
 * never re-alerts, and the digest is keyed on the day + item set.
 */
export async function runScoutWatcher(): Promise<ScoutRunResult> {
  const threshold = getImpactThreshold();
  const raw = await collectRawItems();

  // Dedupe by normalized URL, keeping the first (web-search results come
  // first and tend to carry richer summaries).
  const byUrl = new Map<string, RawItem>();
  for (const item of raw) {
    const key = normalizeUrl(item.url);
    if (!byUrl.has(key)) byUrl.set(key, item);
  }
  const deduped = [...byUrl.values()];

  const emitted: IntelIndustrySignalPayload[] = [];

  for (const item of deduped) {
    const score = scoreItem(item);
    if (score.impactScore < threshold || score.tags.length === 0 || !score.suggestedDivision) {
      continue;
    }

    let payload: IntelIndustrySignalPayload;
    try {
      payload = IntelIndustrySignalPayloadSchema.parse({
        headline: item.title.slice(0, 512),
        summary: (item.summary || item.title).slice(0, 4096),
        sourceUrl: item.url,
        source: item.source,
        tags: score.tags,
        impactScore: score.impactScore,
        suggestedDivision: score.suggestedDivision,
        publishedAt: item.publishedAt,
      });
    } catch (err) {
      // Bad URL or shape — skip rather than poison the run.
      console.warn('[SCOUT] dropping item failing payload validation:', (err as Error).message);
      continue;
    }

    const normUrl = normalizeUrl(item.url);
    const res = await emitEvent({
      type: 'intel.industry.signal',
      sourceAgent: 'SCOUT',
      priority: score.impactScore >= 80 ? 'high' : 'normal',
      payload: payload as unknown as Record<string, unknown>,
      idempotency: {
        sourceType: 'scout_signal',
        sourceRef: normUrl.slice(0, 256),
        contentHash: sha256Hex(`scout_signal|${normUrl}`),
      },
    });
    if (res.isNew) emitted.push(payload);
  }

  // Roll up a daily digest from the items emitted THIS run. Tag frequency
  // across emitted items determines the headline tags.
  const tagCounts = new Map<IntelTag, number>();
  for (const p of emitted) {
    for (const t of p.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  }
  const topTags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([t]) => t);

  let digestEmitted = false;
  if (emitted.length > 0) {
    const date = todayUtc();
    const digestPayload = IntelIndustryDigestPayloadSchema.parse({
      date,
      itemCount: emitted.length,
      scannedCount: deduped.length,
      topTags,
      items: emitted.map((p) => ({
        headline: p.headline,
        sourceUrl: p.sourceUrl,
        impactScore: p.impactScore,
        suggestedDivision: p.suggestedDivision,
        tags: p.tags,
      })),
    });

    const digestRes = await emitEvent({
      type: 'intel.industry.digest',
      sourceAgent: 'SCOUT',
      priority: 'normal',
      payload: digestPayload as unknown as Record<string, unknown>,
      idempotency: {
        sourceType: 'scout_digest',
        sourceRef: date,
        contentHash: sha256Hex(
          `scout_digest|${date}|${emitted.map((p) => normalizeUrl(p.sourceUrl)).sort().join(',')}`,
        ),
      },
    });
    digestEmitted = digestRes.isNew;

    // Surface in the Sentinel dashboard (best-effort; never fails the run).
    try {
      const { sentinel } = await import('./sentinel');
      await sentinel.notify({
        type: 'industry_intel',
        title: `SCOUT daily digest — ${emitted.length} signal${emitted.length === 1 ? '' : 's'}`,
        message:
          `Scanned ${deduped.length} items; ${emitted.length} cleared the relevance threshold (${threshold}). ` +
          `Top areas: ${topTags.join(', ') || 'n/a'}. Highest-impact: ${
            emitted.slice().sort((a, b) => b.impactScore - a.impactScore)[0]?.headline ?? 'n/a'
          }.`,
        agentId: 'SCOUT',
        division: 'executive',
        priority: 2,
      });
    } catch (err) {
      console.warn('[SCOUT] sentinel notify failed (non-fatal):', (err as Error).message);
    }
  }

  console.log(
    `[SCOUT] run complete: scanned=${deduped.length} signals=${emitted.length} digest=${digestEmitted}`,
  );

  return {
    scanned: deduped.length,
    signalsEmitted: emitted.length,
    digestEmitted,
    topTags,
  };
}

export const __scoutInternal = { normalizeUrl, sha256Hex, recencyBoost, IntelTagSchema };
