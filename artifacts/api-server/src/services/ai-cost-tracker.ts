import { db } from '../db';
import { aiUsageLogs } from '@shared/schema';
import { sql, desc, gte } from 'drizzle-orm';
import { createHash } from 'crypto';
import {
  GEMINI_IMAGEN,
  GEMINI_IMAGEN_ULTRA,
  GEMINI_IMAGEN_FAST,
  GEMINI_VIDEO,
  GEMINI_VIDEO_FAST,
} from '../utils/gemini-models';

// Cost entries are normally token-based ({inputPer1M, outputPer1M}). The
// Marketing visual models (Imagen 4 / Veo 3.1) are NOT billed per token —
// Imagen is billed per generated image and Veo per second of video — so they
// carry a flat `unitCostUsd` (+ `unit` label) instead. When `unitCostUsd` is
// set, estimateCost charges `unitCostUsd * units` and ignores the per-token
// rates (which are kept at 0 for these models).
type ModelCost = {
  inputPer1M: number;
  outputPer1M: number;
  unitCostUsd?: number;
  unit?: 'image' | 'second';
};

const MODEL_COSTS: Record<string, ModelCost> = {
  // Gemini 3.5 (Google I/O 2026-05-21 release; pricing mirrors 3.1-flash-lite
  // pending Google's official price-card publication — Google guidance:
  // "often less than half the cost of other frontier models").
  'gemini-3.5-flash': { inputPer1M: 0.10, outputPer1M: 0.40 },
  'nano-banana-pro-preview': { inputPer1M: 0.30, outputPer1M: 30.00 },
  'gemini-3-pro-image-preview': { inputPer1M: 0.40, outputPer1M: 40.00 },
  // Gemini 3.x (legacy after 3.5 bump; kept for fallback + audit trails)
  'gemini-3.1-flash-lite': { inputPer1M: 0.10, outputPer1M: 0.40 },
  'gemini-3-flash-preview': { inputPer1M: 0.15, outputPer1M: 0.60 },
  'gemini-3.1-pro-preview': { inputPer1M: 1.25, outputPer1M: 5.00 },
  'gemini-3.1-flash-image-preview': { inputPer1M: 0.30, outputPer1M: 30.00 },
  // Gemini 2.5 (stable family — GEMINI_FLASH baseline + Task #459 lite tier)
  'gemini-2.5-flash': { inputPer1M: 0.15, outputPer1M: 0.60 },
  // gemini-2.5-flash-lite: GEMINI_FLASH_LITE / GEMINI_FLASH_FALLBACK as of
  // Task #459 (2026-05-29). Cheapest stable non-thinking tier — SCOUT +
  // commitment-extractor high-volume scan/score.
  'gemini-2.5-flash-lite': { inputPer1M: 0.10, outputPer1M: 0.40 },
  'gemini-2.5-pro': { inputPer1M: 1.25, outputPer1M: 5.00 },
  'gemini-2.5-flash-image': { inputPer1M: 0.30, outputPer1M: 30.00 },
  'gemini-1.5-pro': { inputPer1M: 1.25, outputPer1M: 5.00 },
  'gpt-4o': { inputPer1M: 2.50, outputPer1M: 10.00 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.60 },
  'gpt-4.1': { inputPer1M: 2.00, outputPer1M: 8.00 },
  'gpt-4.1-mini': { inputPer1M: 0.40, outputPer1M: 1.60 },
  'claude-sonnet-4-20250514': { inputPer1M: 3.00, outputPer1M: 15.00 },
  'claude-sonnet-4-5': { inputPer1M: 3.00, outputPer1M: 15.00 },
  'claude-haiku-4-5': { inputPer1M: 0.80, outputPer1M: 4.00 },
  'deepseek/deepseek-chat-v3-0324': { inputPer1M: 0.14, outputPer1M: 0.28 },
  'meta-llama/llama-4-maverick': { inputPer1M: 0.20, outputPer1M: 0.30 },
  'qwen/qwen3.5-122b-a10b': { inputPer1M: 0.18, outputPer1M: 0.36 },
  'mistralai/mistral-large': { inputPer1M: 2.00, outputPer1M: 6.00 },
  'x-ai/grok-4-fast': { inputPer1M: 3.00, outputPer1M: 15.00 },
  'deployment:dr-formula-protocol': { inputPer1M: 0.40, outputPer1M: 1.60 },
  'self-hosted': { inputPer1M: 0, outputPer1M: 0 },

  // ── Marketing visual generation (Task #508) ───────────────────────────────
  // Imagen 4 is billed PER GENERATED IMAGE and Veo 3.1 PER SECOND of video —
  // not per token — so these carry a flat unitCostUsd and their per-token rates
  // are 0. Keyed off the GEMINI_* slug constants so the keys track any env
  // override of the model id. Prices reflect Google's published Imagen 4 /
  // Veo 3.1 list rates and far exceed text-model spend, which is exactly why
  // Marketing's costs were previously under-reported.
  [GEMINI_IMAGEN]: { inputPer1M: 0, outputPer1M: 0, unitCostUsd: 0.04, unit: 'image' },
  [GEMINI_IMAGEN_ULTRA]: { inputPer1M: 0, outputPer1M: 0, unitCostUsd: 0.06, unit: 'image' },
  [GEMINI_IMAGEN_FAST]: { inputPer1M: 0, outputPer1M: 0, unitCostUsd: 0.02, unit: 'image' },
  [GEMINI_VIDEO]: { inputPer1M: 0, outputPer1M: 0, unitCostUsd: 0.40, unit: 'second' },
  [GEMINI_VIDEO_FAST]: { inputPer1M: 0, outputPer1M: 0, unitCostUsd: 0.15, unit: 'second' },
};

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

function estimateCost(model: string, tokensIn: number, tokensOut: number, units = 1): number {
  const costs = MODEL_COSTS[model] || { inputPer1M: 1.00, outputPer1M: 3.00 };
  // Per-unit-billed models (Imagen per image, Veo per second): charge the flat
  // unit rate × number of units generated, not the token rates.
  if (costs.unitCostUsd != null) {
    return costs.unitCostUsd * units;
  }
  return (tokensIn * costs.inputPer1M + tokensOut * costs.outputPer1M) / 1_000_000;
}

export function hashPrompt(prompt: string, model: string): string {
  return createHash('sha256').update(`${model}:${prompt}`).digest('hex').substring(0, 32);
}

export async function logAIUsage(params: {
  provider: string;
  model: string;
  agentId?: string;
  callType: string;
  prompt: string;
  responseText: string;
  latencyMs: number;
  qualityScore: number;
  cached: boolean;
  success: boolean;
  fallbackUsed: boolean;
  errorMessage?: string;
  // Number of billable units (images generated / seconds of video) for
  // per-unit-billed models like Imagen 4 and Veo 3.1. Ignored for token-billed
  // models. Defaults to 1.
  units?: number;
}): Promise<void> {
  try {
    const tokensIn = estimateTokens(params.prompt);
    const tokensOut = estimateTokens(params.responseText);
    const cost = params.cached ? 0 : estimateCost(params.model, tokensIn, tokensOut, params.units ?? 1);

    await db.insert(aiUsageLogs).values({
      provider: params.provider,
      model: params.model,
      agentId: params.agentId || null,
      callType: params.callType,
      tokensIn,
      tokensOut,
      estimatedCostUsd: cost.toFixed(6),
      latencyMs: params.latencyMs,
      qualityScore: params.qualityScore,
      cached: params.cached,
      success: params.success,
      fallbackUsed: params.fallbackUsed,
      errorMessage: params.errorMessage || null,
      promptHash: hashPrompt(params.prompt, params.model),
      responseLength: params.responseText.length,
    });
  } catch (err: any) {
    console.warn(`[AI Cost Tracker] Failed to log usage: ${err.message}`);
  }
}

export async function getUsageSummary(period: 'day' | 'week' | 'month' = 'day') {
  const periodMs = period === 'day' ? 86400000 : period === 'week' ? 604800000 : 2592000000;
  const since = new Date(Date.now() - periodMs);

  const [byProvider, byModel, byAgent, byCallType, totals] = await Promise.all([
    db.select({
      provider: aiUsageLogs.provider,
      calls: sql<number>`count(*)::int`,
      totalTokensIn: sql<number>`coalesce(sum(${aiUsageLogs.tokensIn}), 0)::int`,
      totalTokensOut: sql<number>`coalesce(sum(${aiUsageLogs.tokensOut}), 0)::int`,
      totalCost: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::numeric(10,4)`,
      avgLatency: sql<number>`coalesce(avg(${aiUsageLogs.latencyMs}), 0)::int`,
      avgQuality: sql<number>`coalesce(avg(${aiUsageLogs.qualityScore}), 0)::int`,
      successRate: sql<number>`coalesce(round(100.0 * sum(case when ${aiUsageLogs.success} then 1 else 0 end) / nullif(count(*), 0)), 0)::int`,
      cacheHits: sql<number>`coalesce(sum(case when ${aiUsageLogs.cached} then 1 else 0 end), 0)::int`,
    })
      .from(aiUsageLogs)
      .where(gte(aiUsageLogs.createdAt, since))
      .groupBy(aiUsageLogs.provider),

    db.select({
      model: aiUsageLogs.model,
      provider: aiUsageLogs.provider,
      calls: sql<number>`count(*)::int`,
      totalCost: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::numeric(10,4)`,
      avgLatency: sql<number>`coalesce(avg(${aiUsageLogs.latencyMs}), 0)::int`,
    })
      .from(aiUsageLogs)
      .where(gte(aiUsageLogs.createdAt, since))
      .groupBy(aiUsageLogs.model, aiUsageLogs.provider),

    db.select({
      agentId: aiUsageLogs.agentId,
      calls: sql<number>`count(*)::int`,
      totalCost: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::numeric(10,4)`,
      avgLatency: sql<number>`coalesce(avg(${aiUsageLogs.latencyMs}), 0)::int`,
    })
      .from(aiUsageLogs)
      .where(gte(aiUsageLogs.createdAt, since))
      .groupBy(aiUsageLogs.agentId),

    db.select({
      callType: aiUsageLogs.callType,
      calls: sql<number>`count(*)::int`,
      totalCost: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::numeric(10,4)`,
    })
      .from(aiUsageLogs)
      .where(gte(aiUsageLogs.createdAt, since))
      .groupBy(aiUsageLogs.callType),

    db.select({
      totalCalls: sql<number>`count(*)::int`,
      totalCost: sql<string>`coalesce(sum(${aiUsageLogs.estimatedCostUsd}), 0)::numeric(10,4)`,
      totalTokensIn: sql<number>`coalesce(sum(${aiUsageLogs.tokensIn}), 0)::int`,
      totalTokensOut: sql<number>`coalesce(sum(${aiUsageLogs.tokensOut}), 0)::int`,
      avgLatency: sql<number>`coalesce(avg(${aiUsageLogs.latencyMs}), 0)::int`,
      avgQuality: sql<number>`coalesce(avg(${aiUsageLogs.qualityScore}), 0)::int`,
      cacheHits: sql<number>`coalesce(sum(case when ${aiUsageLogs.cached} then 1 else 0 end), 0)::int`,
      successRate: sql<number>`coalesce(round(100.0 * sum(case when ${aiUsageLogs.success} then 1 else 0 end) / nullif(count(*), 0)), 0)::int`,
    })
      .from(aiUsageLogs)
      .where(gte(aiUsageLogs.createdAt, since)),
  ]);

  const totalData = totals[0] || { totalCalls: 0, totalCost: '0', totalTokensIn: 0, totalTokensOut: 0, avgLatency: 0, avgQuality: 0, cacheHits: 0, successRate: 0 };

  const dailyCostRate = period === 'day'
    ? parseFloat(totalData.totalCost)
    : parseFloat(totalData.totalCost) / (periodMs / 86400000);

  return {
    period,
    since: since.toISOString(),
    totals: {
      ...totalData,
      projectedMonthlyCost: (dailyCostRate * 30).toFixed(2),
      projectedDailyCost: dailyCostRate.toFixed(4),
      cacheHitRate: totalData.totalCalls > 0 ? Math.round((totalData.cacheHits / totalData.totalCalls) * 100) : 0,
    },
    byProvider,
    byModel,
    byAgent: byAgent.filter(a => a.agentId),
    byCallType,
    modelCosts: MODEL_COSTS,
  };
}

export async function getRecentLogs(limit = 50) {
  return db.select()
    .from(aiUsageLogs)
    .orderBy(desc(aiUsageLogs.createdAt))
    .limit(limit);
}
