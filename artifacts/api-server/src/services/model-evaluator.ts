/**
 * Multi-provider model evaluator. Generalizes the old huggingface-evaluator stub
 * into a cross-provider scorer (Anthropic / Google / OpenAI / OpenRouter /
 * HuggingFace / Abacus). Runs nightly via the agent scheduler and writes
 * "Proposed Upgrades" cards to the Trustee inbox. Never auto-applies.
 *
 * Private-domain language only — no FDA/regulator references. This is internal
 * PMA tooling, not a clinical decision system.
 */
import { db } from '../db';
import {
  agentUpgradeProposals,
  sentinelNotifications,
  modelEvaluations,
  type InsertAgentUpgradeProposal,
  type InsertModelEvaluation,
} from '@shared/schema';
import { randomUUID } from 'crypto';
import { and, eq, desc, sql } from 'drizzle-orm';
import { AGENT_MODEL_ASSIGNMENTS, resolveAgentModelConfig, type AgentProvider } from './sentinel-orchestrator';
import { log } from '../index';

type Provider = AgentProvider;

interface CandidateModel {
  provider: Provider;
  model: string;
  /** Heuristic capability score 0-100. Calibrated by category. */
  baseScore: number;
  /** Latency tier 0-100 (100 = fastest). */
  latencyScore: number;
  /** Cost tier 0-100 (100 = cheapest). */
  costScore: number;
}

/** Composite weighting: capability dominates, latency/cost are tiebreakers. */
function compositeOf(c: { baseScore: number; latencyScore: number; costScore: number }): number {
  return Math.round(c.baseScore * 0.7 + c.latencyScore * 0.15 + c.costScore * 0.15);
}

/**
 * Run a small benchmark prompt against a candidate provider/model and return
 * measured latency_ms + a success flag. Used by the nightly evaluator to
 * replace static latency priors and to penalize unresponsive candidates.
 * Lightweight (single short prompt, ≤80 tokens) so a full nightly sweep stays
 * within budget. Best-effort: callers must handle failures gracefully.
 */
const BENCHMARK_PROMPTS: Record<string, string> = {
  reasoning:    'Summarize the following in one sentence: "PMA cross-division integrity audit pipeline."',
  fast_routing: 'Return only the word OK.',
  legal:        'List two clauses commonly found in a private membership agreement, one line each.',
  research:     'Name one peer-reviewed journal that publishes nutritional research.',
  vision:       'Describe in one sentence what an apple looks like.',
  formulation:  'Name one common bioavailability enhancer used in supplement formulation.',
};

interface BenchmarkResult { ok: boolean; latencyMs: number; error?: string }

async function benchmarkCandidate(provider: Provider, model: string, category: string): Promise<BenchmarkResult> {
  const prompt = BENCHMARK_PROMPTS[category] ?? BENCHMARK_PROMPTS.reasoning;
  const t0 = Date.now();
  try {
    const { callWithFallback } = await import('./ai-fallback');
    const r = await callWithFallback(prompt, {
      preferredProvider: provider,
      preferredModel: model,
      maxRetries: 0,
      maxTokens: 80,
      callType: 'general',
      skipQualityCheck: true,
    });
    const latencyMs = Date.now() - t0;
    const text = (r as any)?.content ?? (r as any)?.response ?? '';
    return { ok: typeof text === 'string' && text.trim().length > 0, latencyMs };
  } catch (err: any) {
    return { ok: false, latencyMs: Date.now() - t0, error: err?.message ?? String(err) };
  }
}

/** Convert a measured latency in ms into a 0-100 score (higher = faster). */
function latencyMsToScore(ms: number): number {
  // 200ms → 100, 1s → ~85, 3s → ~55, 8s → ~10, 15s+ → 0
  const score = Math.max(0, 100 - (ms - 200) * 0.012);
  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * Curated nightly candidate roster per category. Scores are heuristic priors
 * (community benchmarks + provider capability tier) and are nudged at runtime
 * by credential availability + recent error rate. ARCHITECT only proposes a
 * swap when the candidate beats the incumbent by >= MIN_DELTA.
 */
const MIN_DELTA = 8;

const CATEGORY_CANDIDATES: Record<string, CandidateModel[]> = {
  reasoning: [
    { provider: 'claude',     model: 'claude-sonnet-4-5-20250929',          baseScore: 92, latencyScore: 70, costScore: 55 },
    { provider: 'openai',     model: 'gpt-4o',                              baseScore: 88, latencyScore: 75, costScore: 60 },
    { provider: 'gemini',     model: 'gemini-3.1-pro-preview',              baseScore: 91, latencyScore: 78, costScore: 68 },
    { provider: 'openrouter', model: 'deepseek/deepseek-chat-v3-0324',      baseScore: 82, latencyScore: 78, costScore: 92 },
  ],
  fast_routing: [
    { provider: 'gemini',     model: 'gemini-3.1-flash-lite',               baseScore: 86, latencyScore: 96, costScore: 92 },
    { provider: 'openai',     model: 'gpt-4o-mini',                         baseScore: 80, latencyScore: 92, costScore: 88 },
    { provider: 'openrouter', model: 'deepseek/deepseek-chat-v3-0324',      baseScore: 78, latencyScore: 88, costScore: 92 },
  ],
  legal: [
    { provider: 'claude',     model: 'claude-sonnet-4-5-20250929',          baseScore: 94, latencyScore: 70, costScore: 55 },
    { provider: 'claude',     model: 'claude-sonnet-4-20250514',            baseScore: 90, latencyScore: 72, costScore: 60 },
    { provider: 'gemini',     model: 'gemini-3.1-pro-preview',              baseScore: 86, latencyScore: 78, costScore: 68 },
  ],
  research: [
    { provider: 'gemini',     model: 'gemini-3.1-pro-preview',              baseScore: 91, latencyScore: 78, costScore: 68 },
    { provider: 'claude',     model: 'claude-sonnet-4-5-20250929',          baseScore: 88, latencyScore: 70, costScore: 55 },
    { provider: 'openai',     model: 'gpt-4o',                              baseScore: 85, latencyScore: 75, costScore: 60 },
  ],
  vision: [
    { provider: 'huggingface', model: 'image-generation',                   baseScore: 82, latencyScore: 60, costScore: 85 },
    { provider: 'huggingface', model: 'video-generation',                   baseScore: 78, latencyScore: 40, costScore: 75 },
  ],
  formulation: [
    { provider: 'abacus',     model: 'deployment:dr-formula-protocol',      baseScore: 95, latencyScore: 70, costScore: 60 },
  ],
};

/** Map agent specialty hints to evaluation category. */
function categoryForAgent(agentId: string, specialty: string[]): string {
  const s = specialty.map(x => x.toLowerCase()).join(' ');
  if (/legal|compliance|contracts|pma/.test(s)) return 'legal';
  if (/research|clinical|cellular|peptides|biophysics|microbiome|quantum/.test(s)) return 'research';
  if (/image|video|audio|frequency|design|visual/.test(s)) return 'vision';
  if (/formulation|botanical|bioavailability/.test(s)) return 'formulation';
  if (/orchestration|routing|inbox|scheduling|workspace|triage|classification/.test(s)) return 'fast_routing';
  return 'reasoning';
}

/** Provider availability check (mirrors validateProviderCredentials, lightweight). */
function providerAvailable(p: Provider): boolean {
  // Delegate to the central key resolvers so this stays in lockstep with the
  // rest of the network. Reading raw env vars here was how we ended up with
  // expired secrets shadowing live ones.
  const {
    hasOpenAIKey, hasAnthropicKey, hasGeminiKey,
    hasOpenRouterKey, hasHuggingFaceKey, hasAbacusKey,
  } = require('../utils/provider-keys');
  switch (p) {
    case 'openai': return hasOpenAIKey();
    case 'claude': return hasAnthropicKey();
    case 'gemini': return hasGeminiKey();
    case 'openrouter': return hasOpenRouterKey();
    case 'huggingface': return hasHuggingFaceKey();
    case 'abacus': return hasAbacusKey();
    case 'research': return true;
    default: return false;
  }
}

interface ScoredCandidate extends CandidateModel { composite: number }
interface Evaluation {
  agentId: string;
  category: string;
  current: ScoredCandidate;
  best: ScoredCandidate;
  rationale: string;
  /** Every candidate considered this run (incumbent + alternatives), persisted for audit. */
  ranked: Array<ScoredCandidate & { isIncumbent: boolean }>;
}

function buildIncumbentCandidate(current: { provider: Provider; model: string }, category: string): ScoredCandidate {
  const cands = CATEGORY_CANDIDATES[category] ?? CATEGORY_CANDIDATES.reasoning;
  const match = cands.find(c => c.provider === current.provider && c.model === current.model);
  const base: CandidateModel = match ?? { provider: current.provider, model: current.model, baseScore: 70, latencyScore: 65, costScore: 65 };
  // Penalize incumbent when its provider has no credentials (forces eval to reroute).
  let qual = base.baseScore;
  if (!providerAvailable(current.provider)) qual -= 20;
  qual = Math.max(0, Math.min(100, qual));
  const scored: ScoredCandidate = { ...base, baseScore: qual, composite: 0 };
  scored.composite = compositeOf(scored);
  return scored;
}

function rankCandidates(category: string): ScoredCandidate[] {
  const cands = (CATEGORY_CANDIDATES[category] ?? []).filter(c => providerAvailable(c.provider));
  return cands
    .map(c => ({ ...c, composite: compositeOf(c) } as ScoredCandidate))
    .sort((a, b) => b.composite - a.composite);
}

/** Evaluate every assigned agent and produce a list of candidate proposals. */
export function evaluateAllAgents(): Evaluation[] {
  const out: Evaluation[] = [];
  for (const agentId of Object.keys(AGENT_MODEL_ASSIGNMENTS)) {
    // Use resolveAgentModelConfig so we evaluate against the EFFECTIVE current
    // assignment (incl. any Trustee-applied runtime overrides), not the static
    // baseline. Otherwise nightly proposals can drift from real routing.
    const cfg = resolveAgentModelConfig(agentId);
    const category = categoryForAgent(agentId, cfg.specialty);
    const incumbent = buildIncumbentCandidate({ provider: cfg.provider, model: cfg.model }, category);
    const ranked = rankCandidates(category);
    const best = ranked[0];
    const ledger: Array<ScoredCandidate & { isIncumbent: boolean }> = [
      { ...incumbent, isIncumbent: true },
      ...ranked
        .filter(c => !(c.provider === incumbent.provider && c.model === incumbent.model))
        .map(c => ({ ...c, isIncumbent: false })),
    ];
    if (!best) {
      out.push({ agentId, category, current: incumbent, best: incumbent, rationale: 'No eligible candidates with credentials.', ranked: ledger });
      continue;
    }
    if (best.provider === incumbent.provider && best.model === incumbent.model) {
      out.push({ agentId, category, current: incumbent, best: incumbent, rationale: `Incumbent ${incumbent.provider}/${incumbent.model} retains top composite score (${incumbent.composite}).`, ranked: ledger });
      continue;
    }
    if (best.composite - incumbent.composite < MIN_DELTA) {
      out.push({ agentId, category, current: incumbent, best, rationale: `Best candidate ${best.provider}/${best.model} composite ${best.composite} only beats incumbent (${incumbent.composite}) by ${best.composite - incumbent.composite} pts (< MIN_DELTA=${MIN_DELTA}). Holding.`, ranked: ledger });
      continue;
    }
    out.push({
      agentId,
      category,
      current: incumbent,
      best,
      rationale: `Category "${category}": ${best.provider}/${best.model} composite ${best.composite} (quality ${best.baseScore}, latency ${best.latencyScore}, cost ${best.costScore}) vs incumbent ${incumbent.provider}/${incumbent.model} composite ${incumbent.composite}. Beats incumbent by ${best.composite - incumbent.composite} pts; provider credentials available.`,
      ranked: ledger,
    });
  }
  return out;
}

/**
 * Nightly entry-point: run evaluation, dedupe against existing pending proposals,
 * persist new proposals and write a Trustee inbox card per proposal.
 */
export async function runNightlyModelEvaluation(): Promise<{ created: number; skipped: number; runId: string }> {
  const runId = randomUUID();
  const runAt = new Date().toISOString();
  const evals = evaluateAllAgents();
  let created = 0;
  let skipped = 0;

  // Run real benchmark prompts for every distinct (provider, model, category)
  // and merge measured latency + responsiveness into the candidate scores.
  const benchKey = (p: string, m: string, c: string) => `${p}|${m}|${c}`;
  const benchCache = new Map<string, BenchmarkResult>();
  const liveBenchmarkEnabled = process.env.ENABLE_LIVE_BENCHMARK !== 'false';
  if (liveBenchmarkEnabled) {
    const distinct = new Map<string, { provider: Provider; model: string; category: string }>();
    for (const ev of evals) {
      for (const c of ev.ranked) {
        const k = benchKey(c.provider, c.model, ev.category);
        if (!distinct.has(k)) distinct.set(k, { provider: c.provider, model: c.model, category: ev.category });
      }
    }
    for (const [k, v] of distinct) {
      try {
        benchCache.set(k, await benchmarkCandidate(v.provider, v.model, v.category));
      } catch (err: any) {
        benchCache.set(k, { ok: false, latencyMs: 0, error: err?.message ?? 'bench failed' });
      }
    }
  }

  // Persist EVERY candidate considered (incumbent + alternatives) for full audit trail.
  const evalRows: InsertModelEvaluation[] = [];
  for (const ev of evals) {
    for (const c of ev.ranked) {
      const bench = benchCache.get(benchKey(c.provider, c.model, ev.category));
      const measuredLatencyScore = bench && bench.ok ? latencyMsToScore(bench.latencyMs) : c.latencyScore;
      // Responsiveness penalty: failed bench = -25 quality; success = +0
      const measuredQualityScore = bench
        ? (bench.ok ? c.baseScore : Math.max(0, c.baseScore - 25))
        : c.baseScore;
      const measuredComposite = compositeOf({ baseScore: measuredQualityScore, latencyScore: measuredLatencyScore, costScore: c.costScore });
      // Update in-memory scores so proposal selection reflects measured results.
      c.baseScore = measuredQualityScore;
      c.latencyScore = measuredLatencyScore;
      c.composite = measuredComposite;
      evalRows.push({
        runId,
        agentId: ev.agentId,
        category: ev.category,
        provider: c.provider,
        model: c.model,
        isIncumbent: c.isIncumbent,
        qualityScore: measuredQualityScore,
        latencyScore: measuredLatencyScore,
        costScore: c.costScore,
        compositeScore: measuredComposite,
        benchmarkNotes: bench
          ? (bench.ok
              ? `Live benchmark OK in ${bench.latencyMs}ms (prompt category: ${ev.category}).`
              : `Live benchmark FAILED in ${bench.latencyMs}ms: ${bench.error ?? 'no response'}.`)
          : (c.isIncumbent ? 'Incumbent baseline (live benchmark disabled).' : 'Candidate (live benchmark disabled).'),
      });
    }
    // Re-rank ledger after measurement so ev.best reflects measured composites.
    ev.ranked.sort((a, b) => b.composite - a.composite);
    const rankedAlts = ev.ranked.filter(c => !c.isIncumbent);
    const incumbent = ev.ranked.find(c => c.isIncumbent)!;
    ev.current = incumbent;
    ev.best = rankedAlts[0] ?? incumbent;
  }
  if (evalRows.length > 0) {
    await db.insert(modelEvaluations).values(evalRows);
  }

  for (const ev of evals) {
    if (ev.best.provider === ev.current.provider && ev.best.model === ev.current.model) continue;
    if (ev.best.composite - ev.current.composite < MIN_DELTA) continue;

    // Skip if an active proposed/applied entry already exists for this agent+target
    const existing = await db
      .select({ id: agentUpgradeProposals.id })
      .from(agentUpgradeProposals)
      .where(and(
        eq(agentUpgradeProposals.agentId, ev.agentId),
        eq(agentUpgradeProposals.proposedProvider, ev.best.provider),
        eq(agentUpgradeProposals.proposedModel, ev.best.model),
        sql`${agentUpgradeProposals.status} IN ('proposed','applied')`,
      ))
      .limit(1);
    if (existing.length > 0) { skipped++; continue; }

    const insert: InsertAgentUpgradeProposal = {
      agentId: ev.agentId,
      currentProvider: ev.current.provider,
      currentModel: ev.current.model,
      proposedProvider: ev.best.provider,
      proposedModel: ev.best.model,
      category: ev.category,
      rationale: ev.rationale,
      scoreCurrent: ev.current.composite,
      scoreProposed: ev.best.composite,
      evaluationDetails: {
        runId,
        runAt,
        currentBreakdown: { quality: ev.current.baseScore, latency: ev.current.latencyScore, cost: ev.current.costScore, composite: ev.current.composite },
        proposedBreakdown: { quality: ev.best.baseScore, latency: ev.best.latencyScore, cost: ev.best.costScore, composite: ev.best.composite },
      },
      status: 'proposed',
    };
    const [row] = await db.insert(agentUpgradeProposals).values(insert).returning();

    await db.insert(sentinelNotifications).values({
      type: 'system_alert',
      title: `Proposed Upgrade — ${ev.agentId}`,
      message: `ARCHITECT proposes ${ev.best.provider}/${ev.best.model} for ${ev.agentId} (currently ${ev.current.provider}/${ev.current.model}). ${ev.rationale} Apply via the Cross-Division Health → Proposed Upgrades panel. Proposal id: ${row.id}`,
      agentId: 'ARCHITECT',
      priority: 2,
    });
    created++;
  }

  log(`[MODEL-EVALUATOR] Nightly run complete (run=${runId}): ${created} new proposals, ${skipped} duplicates skipped, ${evalRows.length} eval rows persisted`, 'model-evaluator');
  return { created, skipped, runId };
}

/** Count proposals currently awaiting Trustee review. Used by the system audit digest. */
export async function countOpenProposals(): Promise<number> {
  const [row] = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(agentUpgradeProposals)
    .where(eq(agentUpgradeProposals.status, 'proposed'));
  return Number(row?.c ?? 0);
}

export async function listProposals(status?: 'proposed' | 'applied' | 'rejected' | 'superseded') {
  const q = db.select().from(agentUpgradeProposals);
  const rows = status
    ? await q.where(eq(agentUpgradeProposals.status, status)).orderBy(desc(agentUpgradeProposals.createdAt))
    : await q.orderBy(desc(agentUpgradeProposals.createdAt)).limit(50);
  return rows;
}
