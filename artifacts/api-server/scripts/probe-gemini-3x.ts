#!/usr/bin/env tsx
/**
 * Task #448 — Gemini 3.x Sandbox Probe
 *
 * Read-only probe of the Gemini model tier currently advertised by the
 * AI Integrations proxy + the user's own GEMINI_API_KEY. Produces a
 * per-model report covering availability, latency, output-length, JSON
 * schema validation rate, and a small LLM-as-judge quality score.
 *
 * NO production agent assignments change. Outputs land in
 * `artifacts/api-server/.local/probe-results/`.
 *
 * Usage:
 *   pnpm --filter @workspace/api-server run probe:gemini-3x
 *   PROBE_N=5 pnpm --filter @workspace/api-server run probe:gemini-3x  (smoke)
 *   PROBE_MODELS=gemini-2.5-flash,gemini-3-flash-preview pnpm … (subset)
 *   PROBE_SKIP_JUDGE=1 pnpm … (skip Claude-as-judge to save Anthropic cost)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import pLimit from 'p-limit';

import { resolveGeminiKey } from '../src/utils/provider-keys.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(REPO_ROOT, '.local', 'probe-results');
const KB_DIR = path.join(REPO_ROOT, 'knowledge-base');

const DEFAULT_MODELS = [
  'gemini-3.1-pro-preview',
  'gemini-3-flash-preview',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
] as const;
const IMAGE_MODEL = 'gemini-3-pro-image-preview';

const N = Number(process.env.PROBE_N || 20);
const CONCURRENCY = Number(process.env.PROBE_CONCURRENCY || 2);
const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 30_000);
const SKIP_JUDGE = process.env.PROBE_SKIP_JUDGE === '1';
const SKIP_IMAGE_SMOKE = process.env.PROBE_SKIP_IMAGE_SMOKE === '1';
const SKIP_CLASS_C = process.env.PROBE_SKIP_CLASS_C === '1';
const OUTPUT_TAG = process.env.PROBE_OUTPUT_TAG || '';
const MODELS = (process.env.PROBE_MODELS
  ? process.env.PROBE_MODELS.split(',').map(s => s.trim()).filter(Boolean)
  : [...DEFAULT_MODELS]
) as string[];
const BASELINE_MODEL = 'gemini-2.5-flash';

// --- Prompt fixtures ----------------------------------------------------------

const PROMPT_A_SHORT = {
  system:
    'You are AURORA, a frequency-medicine assistant in the FFPMA (Forgotten Formula PMA) network. Answer member questions in 1–3 sentences. Be specific and avoid medical-treatment language.',
  user: 'What Solfeggio frequency is most often paired with DNA repair work, and roughly what Hz?',
};

const JsonSchema = z.object({
  protocol_name: z.string().min(3),
  target_concern: z.string().min(3),
  duration_days: z.number().int().positive().max(120),
  ingredients: z.array(z.object({
    name: z.string().min(2),
    dose: z.string().min(1),
    frequency_per_day: z.number().int().positive().max(8),
  })).min(2).max(8),
  contraindications: z.array(z.string()).min(0),
});
type JsonShape = z.infer<typeof JsonSchema>;

const PROMPT_B_JSON = {
  system:
    'You are DR-FORMULA. Reply with ONLY a single JSON object — no prose, no code fences, no commentary. The object must match this TypeScript shape exactly: { protocol_name: string; target_concern: string; duration_days: number; ingredients: Array<{ name: string; dose: string; frequency_per_day: number }>; contraindications: string[] }',
  user: 'Build a 30-day botanical support protocol for mild seasonal sluggishness. Include 4 ingredients.',
};

function loadLongContextFixture(): string {
  // Real anonymized dark-field microscopy training material (~345 KB).
  // Take ~20 KB ≈ 10 pages so the prompt mirrors HELIX/RESONANCE
  // long-context workloads while keeping each call's wall time under
  // the per-trial timeout AND keeping the script's resident memory low
  // when concurrent workflows are also live in the sandbox.
  const raw = fs.readFileSync(path.join(KB_DIR, 'Dark_Field_Microscopy_Dumrese_Manual.txt'), 'utf8');
  return raw.slice(0, 20_000);
}

function buildPromptC() {
  return {
    system:
      'You are HELIX. Read the provided reference material and produce a tight reasoning summary suitable for a research review. Cite specific concepts from the text by name. Do not invent terminology.',
    user: `Summarize the three most important diagnostic phenomena described in the reference material below, and explain — using only the text — why each one matters for live-blood analysis. Be concrete, not generic.\n\n=== REFERENCE START ===\n${loadLongContextFixture()}\n=== REFERENCE END ===`,
  };
}

// --- Result types -------------------------------------------------------------

interface TrialResult {
  model: string;
  promptClass: 'A' | 'B' | 'C' | 'IMAGE';
  trial: number;
  ok: boolean;
  status: 'ok' | 'timeout' | 'empty' | 'schema_fail' | 'error';
  latencyMs: number;
  outputChars: number;
  errorMessage?: string;
  judgeScore?: number; // 1–5
  judgeReason?: string;
  responsePreview?: string; // first 240 chars for inspection
}

interface ModelClassSummary {
  model: string;
  promptClass: 'A' | 'B' | 'C' | 'IMAGE';
  n: number;
  successRate: number;
  emptyRate: number;
  schemaFailRate: number;
  errorRate: number;
  timeoutRate: number;
  latencyP50: number;
  latencyP95: number;
  meanOutputChars: number;
  meanJudgeScore?: number;
  judgeScoreCI95?: [number, number];
}

// --- Gemini caller (mirrors callGemini in ai-fallback.ts) --------------------

async function callGemini(opts: {
  model: string;
  systemPrompt?: string;
  userPrompt: string;
  responseMimeType?: 'application/json' | 'text/plain';
}): Promise<string> {
  const { GoogleGenAI } = await import('@google/genai');
  const apiKey = resolveGeminiKey();
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');
  const ai = new GoogleGenAI({ apiKey });
  const fullPrompt = opts.systemPrompt
    ? `${opts.systemPrompt}\n\n${opts.userPrompt}`
    : opts.userPrompt;
  const config: Record<string, unknown> = {};
  // 3.x-flash-preview burns thinking tokens by default — match production
  // (callGemini in ai-fallback.ts disables thinking for chat-path calls on
  // 3.5-* models). We extend the same disable to 3.x-flash-preview so the
  // latency/cost numbers reflect the path our agents would actually use.
  if (opts.model.startsWith('gemini-3.5') || opts.model.startsWith('gemini-3-flash')) {
    config.thinkingConfig = { thinkingBudget: 0 };
  }
  if (opts.responseMimeType) {
    config.responseMimeType = opts.responseMimeType;
  }
  const response = await ai.models.generateContent({
    model: opts.model,
    contents: fullPrompt,
    ...(Object.keys(config).length ? { config } : {}),
  });
  return response.text || '';
}

async function callGeminiImageSmoke(model: string): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = performance.now();
  try {
    const { GoogleGenAI, Modality } = await import('@google/genai');
    const apiKey = resolveGeminiKey();
    if (!apiKey) throw new Error('GEMINI_API_KEY not configured');
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: 'A tiny abstract test pattern of overlapping translucent circles, no text.',
      config: { responseModalities: [Modality.IMAGE] },
    });
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const hasImage = parts.some((p: any) => p?.inlineData?.data);
    if (!hasImage) throw new Error('no image in response');
    return { ok: true, latencyMs: performance.now() - start };
  } catch (e: any) {
    return { ok: false, latencyMs: performance.now() - start, error: e?.message || String(e) };
  }
}

// --- Claude-as-judge ----------------------------------------------------------

async function judgeWithClaude(args: {
  prompt: string;
  baseline: string;
  candidate: string;
}): Promise<{ score: number; reason: string } | null> {
  if (SKIP_JUDGE) return null;
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const Anthropic = (await import('@anthropic-ai/sdk')).default;
  const client = new Anthropic({ apiKey: key });
  const judgePrompt = `You are grading two AI responses to the SAME prompt for the FFPMA agent network. Score the CANDIDATE response from 1 to 5 based on quality vs the BASELINE.

Rubric:
- 5 = clearly better than baseline (more specific, accurate, well-structured)
- 4 = somewhat better than baseline
- 3 = roughly equal quality
- 2 = somewhat worse than baseline
- 1 = clearly worse than baseline (empty, refusal, off-topic, hallucinated)

Reply with ONLY a JSON object: {"score": <1-5 integer>, "reason": "<≤80 chars>"}

PROMPT:
${args.prompt.slice(0, 2_000)}

BASELINE RESPONSE:
${args.baseline.slice(0, 4_000)}

CANDIDATE RESPONSE:
${args.candidate.slice(0, 4_000)}`;
  try {
    const resp = await client.messages.create({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 200,
      messages: [{ role: 'user', content: judgePrompt }],
    });
    const text = resp.content.find(c => c.type === 'text');
    if (!text || !('text' in text)) return null;
    const match = text.text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { score: number; reason: string };
    if (typeof parsed.score !== 'number' || parsed.score < 1 || parsed.score > 5) return null;
    return { score: parsed.score, reason: String(parsed.reason || '').slice(0, 80) };
  } catch {
    return null;
  }
}

// --- Probe runners ------------------------------------------------------------

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout after ${ms}ms (${label})`)), ms);
    p.then(v => { clearTimeout(t); resolve(v); },
           e => { clearTimeout(t); reject(e); });
  });
}

async function runTrial(args: {
  model: string;
  promptClass: 'A' | 'B' | 'C';
  trial: number;
  baselineByClass: Map<string, string>;
}): Promise<TrialResult> {
  const { model, promptClass, trial, baselineByClass } = args;
  const fixture =
    promptClass === 'A' ? PROMPT_A_SHORT
    : promptClass === 'B' ? PROMPT_B_JSON
    : buildPromptC();
  const start = performance.now();
  try {
    const text = await withTimeout(
      callGemini({
        model,
        systemPrompt: fixture.system,
        userPrompt: fixture.user,
        responseMimeType: promptClass === 'B' ? 'application/json' : 'text/plain',
      }),
      TIMEOUT_MS,
      `${model}/${promptClass}/trial${trial}`,
    );
    const latencyMs = performance.now() - start;
    if (!text || text.trim().length === 0) {
      return {
        model, promptClass, trial, ok: false, status: 'empty',
        latencyMs, outputChars: 0,
      };
    }
    if (promptClass === 'B') {
      try {
        const parsed = JSON.parse(text);
        JsonSchema.parse(parsed);
      } catch (e: any) {
        return {
          model, promptClass, trial, ok: false, status: 'schema_fail',
          latencyMs, outputChars: text.length,
          errorMessage: (e?.message || String(e)).slice(0, 200),
          responsePreview: text.slice(0, 240),
        };
      }
    }
    let judge: { score: number; reason: string } | null = null;
    if (promptClass === 'A' || promptClass === 'C') {
      const baseline = baselineByClass.get(promptClass);
      if (baseline) {
        const promptForJudge = promptClass === 'A'
          ? `${PROMPT_A_SHORT.system}\n\n${PROMPT_A_SHORT.user}`
          : `${buildPromptC().system}\n\n[long-context summary task]`;
        judge = await judgeWithClaude({ prompt: promptForJudge, baseline, candidate: text });
      }
    }
    return {
      model, promptClass, trial, ok: true, status: 'ok',
      latencyMs, outputChars: text.length,
      ...(judge ? { judgeScore: judge.score, judgeReason: judge.reason } : {}),
      responsePreview: text.slice(0, 240),
    };
  } catch (e: any) {
    const latencyMs = performance.now() - start;
    const msg = e?.message || String(e);
    const isTimeout = /timeout after/i.test(msg);
    return {
      model, promptClass, trial, ok: false,
      status: isTimeout ? 'timeout' : 'error',
      latencyMs, outputChars: 0,
      errorMessage: msg.slice(0, 240),
    };
  }
}

function percentile(values: number[], pct: number): number {
  // Nearest-rank percentile (NIST). For N=20 p95: ceil(0.95*20)=19 → idx=18
  // → returns the 19th-largest value, NOT the max. This matches the
  // common stats-library default and the way our p95 SLOs are typically
  // interpreted in observability dashboards.
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(pct * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

function summarizeClass(trials: TrialResult[]): ModelClassSummary {
  const first = trials[0];
  const n = trials.length;
  const successCount = trials.filter(t => t.ok).length;
  const emptyCount = trials.filter(t => t.status === 'empty').length;
  const schemaFailCount = trials.filter(t => t.status === 'schema_fail').length;
  const errorCount = trials.filter(t => t.status === 'error').length;
  const timeoutCount = trials.filter(t => t.status === 'timeout').length;
  const latencies = trials.map(t => t.latencyMs);
  const outChars = trials.filter(t => t.ok).map(t => t.outputChars);
  const judgeScores = trials.filter(t => typeof t.judgeScore === 'number').map(t => t.judgeScore!);
  let meanJudgeScore: number | undefined;
  let judgeScoreCI95: [number, number] | undefined;
  if (judgeScores.length > 0) {
    const mean = judgeScores.reduce((a, b) => a + b, 0) / judgeScores.length;
    meanJudgeScore = Math.round(mean * 100) / 100;
    if (judgeScores.length >= 2) {
      const variance = judgeScores.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (judgeScores.length - 1);
      const stderr = Math.sqrt(variance / judgeScores.length);
      const margin = 1.96 * stderr;
      judgeScoreCI95 = [
        Math.round((mean - margin) * 100) / 100,
        Math.round((mean + margin) * 100) / 100,
      ];
    }
  }
  return {
    model: first.model,
    promptClass: first.promptClass as ModelClassSummary['promptClass'],
    n,
    successRate: Math.round((successCount / n) * 1000) / 1000,
    emptyRate: Math.round((emptyCount / n) * 1000) / 1000,
    schemaFailRate: Math.round((schemaFailCount / n) * 1000) / 1000,
    errorRate: Math.round((errorCount / n) * 1000) / 1000,
    timeoutRate: Math.round((timeoutCount / n) * 1000) / 1000,
    latencyP50: Math.round(percentile(latencies, 0.5)),
    latencyP95: Math.round(percentile(latencies, 0.95)),
    meanOutputChars: outChars.length ? Math.round(outChars.reduce((a, b) => a + b, 0) / outChars.length) : 0,
    ...(meanJudgeScore !== undefined ? { meanJudgeScore } : {}),
    ...(judgeScoreCI95 ? { judgeScoreCI95 } : {}),
  };
}

// --- Recommendation logic -----------------------------------------------------

function recommendFlash(summaries: ModelClassSummary[]): string {
  return recommendTier(summaries, 'gemini-3-flash-preview', 'gemini-2.5-flash', 'GEMINI_FLASH_MODEL');
}
function recommendPro(summaries: ModelClassSummary[]): string {
  return recommendTier(summaries, 'gemini-3.1-pro-preview', 'gemini-2.5-pro', 'GEMINI_PRO_MODEL');
}

function recommendTier(
  summaries: ModelClassSummary[],
  candidate: string,
  baseline: string,
  envVar: string,
): string {
  const cand = summaries.filter(s => s.model === candidate);
  const base = summaries.filter(s => s.model === baseline);
  if (cand.length === 0 || base.length === 0) {
    return `**${candidate} → ${baseline}: SKIP** (one or both models not probed)`;
  }
  const candSuccess = cand.reduce((a, s) => a + s.successRate, 0) / cand.length;
  const baseSuccess = base.reduce((a, s) => a + s.successRate, 0) / base.length;
  const candP95 = cand.reduce((a, s) => a + s.latencyP95, 0) / cand.length;
  const baseP95 = base.reduce((a, s) => a + s.latencyP95, 0) / base.length;
  const candJudge = cand.filter(s => typeof s.meanJudgeScore === 'number').map(s => s.meanJudgeScore!);
  const judgeMean = candJudge.length ? candJudge.reduce((a, b) => a + b, 0) / candJudge.length : NaN;

  // Promote if: candidate succeeds ≥ baseline AND latency not >2× worse AND
  // judge score ≥ 2.7 (i.e. not clearly worse than baseline).
  const candidateWins =
    candSuccess >= baseSuccess - 0.05 &&
    candP95 <= baseP95 * 2 &&
    (Number.isNaN(judgeMean) || judgeMean >= 2.7);
  const verdict = candidateWins ? 'GO' : 'HOLD';
  const flip = `\`${envVar}=${candidate}\``;
  return `**${candidate} vs ${baseline}: ${verdict}**\n  - success: ${(candSuccess * 100).toFixed(1)}% vs ${(baseSuccess * 100).toFixed(1)}%\n  - latency p95: ${Math.round(candP95)}ms vs ${Math.round(baseP95)}ms\n  - judge mean (1–5): ${Number.isNaN(judgeMean) ? 'n/a' : judgeMean.toFixed(2)}\n  - promote command: ${flip}`;
}

// --- Report writers -----------------------------------------------------------

function fmtPercent(n: number) { return `${(n * 100).toFixed(1)}%`; }

function renderMarkdown(args: {
  startedAt: string;
  finishedAt: string;
  durationSec: number;
  summaries: ModelClassSummary[];
  imageSmoke: { model: string; ok: boolean; latencyMs: number; error?: string };
  config: { n: number; concurrency: number; timeoutMs: number; skipJudge: boolean; models: string[] };
}): string {
  const { startedAt, finishedAt, durationSec, summaries, imageSmoke, config } = args;
  const flashRec = recommendFlash(summaries);
  const proRec = recommendPro(summaries);
  const lines: string[] = [];
  lines.push('# Gemini 3.x Sandbox Probe Results');
  lines.push('');
  lines.push(`**Started:** ${startedAt}  `);
  lines.push(`**Finished:** ${finishedAt}  `);
  lines.push(`**Duration:** ${durationSec.toFixed(1)}s  `);
  lines.push(`**Trials per (model, class):** ${config.n}  `);
  lines.push(`**Concurrency:** ${config.concurrency}  `);
  lines.push(`**Per-call timeout:** ${config.timeoutMs}ms  `);
  lines.push(`**Claude judge:** ${config.skipJudge ? 'skipped' : 'enabled (claude-sonnet-4-5-20250929)'}  `);
  lines.push(`**Models probed:** ${config.models.join(', ')}  `);
  lines.push('');
  lines.push('## Go / No-Go Recommendation');
  lines.push('');
  lines.push('### Flash tier');
  lines.push(flashRec);
  lines.push('');
  lines.push('### Pro tier');
  lines.push(proRec);
  lines.push('');
  lines.push('> Promotion via env var only — no code change. The static map in `sentinel-orchestrator.ts:AGENT_MODEL_ASSIGNMENTS` reads `GEMINI_FLASH` / `GEMINI_PRO` from `utils/gemini-models.ts`, which honor these env overrides. Roll back by unsetting the env var.');
  lines.push('');
  lines.push('## Per-model summary');
  lines.push('');
  lines.push('| Model | Class | n | Success | Empty | Schema fail | Error | Timeout | p50 ms | p95 ms | Out chars | Judge (1–5) |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of summaries) {
    const judge = typeof s.meanJudgeScore === 'number'
      ? `${s.meanJudgeScore.toFixed(2)}${s.judgeScoreCI95 ? ` [${s.judgeScoreCI95[0].toFixed(2)}, ${s.judgeScoreCI95[1].toFixed(2)}]` : ''}`
      : '–';
    lines.push(`| ${s.model} | ${s.promptClass} | ${s.n} | ${fmtPercent(s.successRate)} | ${fmtPercent(s.emptyRate)} | ${fmtPercent(s.schemaFailRate)} | ${fmtPercent(s.errorRate)} | ${fmtPercent(s.timeoutRate)} | ${s.latencyP50} | ${s.latencyP95} | ${s.meanOutputChars} | ${judge} |`);
  }
  lines.push('');
  lines.push('### Prompt class legend');
  lines.push('');
  lines.push('- **A** — short factual chat (mirrors DIANE/PAT/SAM workload)');
  lines.push('- **B** — structured JSON output with Zod schema validation (mirrors DR-FORMULA / SYNTHESIS workload)');
  lines.push('- **C** — long-context reasoning over ~20 KB anonymized dark-field microscopy manual (mirrors HELIX / RESONANCE workload)');
  lines.push('');
  lines.push('## Image-tier smoke');
  lines.push('');
  lines.push(`- **${imageSmoke.model}:** ${imageSmoke.ok ? `✅ live (${Math.round(imageSmoke.latencyMs)}ms)` : `❌ failed — ${imageSmoke.error ?? 'unknown'}`}`);
  lines.push('');
  lines.push('## Suggested follow-up task (NOT created by this probe)');
  lines.push('');
  lines.push('A separate task should be opened to:');
  lines.push('1. Apply the GO/HOLD verdict per tier via env vars on the api-server deployment.');
  lines.push('2. 24h soak: monitor `agent_event_log` and `/api/sentinel/agents/health` for fallback-rate or `model_down` spikes.');
  lines.push('3. Roll back the env var if the fallback rate exceeds the previous baseline by >2× in any 1-hour window.');
  lines.push('4. Update `docs/AGENT_PROVIDER_MATRIX.md` with the promotion date.');
  lines.push('');
  lines.push('Task #449 (Model Fleet Refresh — Multi-Provider + PRISM Video) is the umbrella for the cross-provider rollout and will consume this report.');
  lines.push('');
  return lines.join('\n');
}

// --- Main ---------------------------------------------------------------------

async function main() {
  if (!resolveGeminiKey()) {
    console.error('[probe] GEMINI_API_KEY (or AI_INTEGRATIONS_GEMINI_API_KEY) not set. Aborting.');
    process.exit(1);
  }
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const startedAt = new Date().toISOString();
  const startMs = performance.now();
  console.log(`[probe] models=${MODELS.join(',')} N=${N} concurrency=${CONCURRENCY} timeout=${TIMEOUT_MS}ms judge=${SKIP_JUDGE ? 'off' : 'on'}`);

  const classes: Array<'A' | 'B' | 'C'> = SKIP_CLASS_C ? ['A', 'B'] : ['A', 'B', 'C'];

  // 1) Generate baselines (gemini-2.5-flash on classes A and C) for the judge.
  const baselineByClass = new Map<string, string>();
  if (!SKIP_JUDGE) {
    console.log('[probe] generating baselines on', BASELINE_MODEL);
    try {
      const a = await withTimeout(callGemini({
        model: BASELINE_MODEL,
        systemPrompt: PROMPT_A_SHORT.system,
        userPrompt: PROMPT_A_SHORT.user,
      }), TIMEOUT_MS, 'baseline-A');
      if (a) baselineByClass.set('A', a);
      if (!SKIP_CLASS_C) {
        const c = buildPromptC();
        const cText = await withTimeout(callGemini({
          model: BASELINE_MODEL,
          systemPrompt: c.system,
          userPrompt: c.user,
        }), TIMEOUT_MS, 'baseline-C');
        if (cText) baselineByClass.set('C', cText);
      }
      console.log(`[probe] baselines ready (A=${baselineByClass.get('A')?.length || 0} chars, C=${baselineByClass.get('C')?.length || 0} chars)`);
    } catch (e: any) {
      console.warn('[probe] baseline generation failed:', e?.message || e);
    }
  }

  // 2) Build trial matrix and run with bounded concurrency.
  const limit = pLimit(CONCURRENCY);
  const allTrials: TrialResult[] = [];
  const summaries: ModelClassSummary[] = [];
  const tasks: Promise<TrialResult>[] = [];
  for (const model of MODELS) {
    for (const cls of classes) {
      for (let trial = 1; trial <= N; trial++) {
        tasks.push(limit(() => runTrial({ model, promptClass: cls, trial, baselineByClass })));
      }
    }
  }
  let done = 0;
  const tracked = tasks.map(p => p.then(r => {
    done++;
    if (done % 5 === 0 || done === tasks.length) {
      console.log(`[probe] ${done}/${tasks.length} trials complete`);
    }
    return r;
  }));
  const results = await Promise.all(tracked);
  allTrials.push(...results);

  // 3) Summarize per (model, class).
  for (const model of MODELS) {
    for (const cls of classes) {
      const subset = allTrials.filter(t => t.model === model && t.promptClass === cls);
      if (subset.length > 0) summaries.push(summarizeClass(subset));
    }
  }

  // 4) Image-tier smoke (skippable when running per-model batches).
  let imageSmoke: { model: string; ok: boolean; latencyMs: number; error?: string };
  if (SKIP_IMAGE_SMOKE) {
    imageSmoke = { model: IMAGE_MODEL, ok: false, latencyMs: 0, error: 'skipped (PROBE_SKIP_IMAGE_SMOKE=1)' };
  } else {
    console.log('[probe] smoke-testing image model', IMAGE_MODEL);
    imageSmoke = { model: IMAGE_MODEL, ...(await callGeminiImageSmoke(IMAGE_MODEL)) };
  }

  const finishedAt = new Date().toISOString();
  const durationSec = (performance.now() - startMs) / 1000;

  // 5) Write JSON + Markdown.
  const stamp = startedAt.replace(/[:.]/g, '-');
  const tagSuffix = OUTPUT_TAG ? `-${OUTPUT_TAG}` : '';
  const jsonPath = path.join(RESULTS_DIR, `gemini-3x-${stamp}${tagSuffix}.json`);
  const mdPath = path.join(RESULTS_DIR, `gemini-3x-${stamp}${tagSuffix}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify({
    config: { n: N, concurrency: CONCURRENCY, timeoutMs: TIMEOUT_MS, skipJudge: SKIP_JUDGE, models: MODELS },
    startedAt, finishedAt, durationSec,
    summaries, imageSmoke,
    trials: allTrials,
  }, null, 2));
  fs.writeFileSync(mdPath, renderMarkdown({
    startedAt, finishedAt, durationSec, summaries, imageSmoke,
    config: { n: N, concurrency: CONCURRENCY, timeoutMs: TIMEOUT_MS, skipJudge: SKIP_JUDGE, models: MODELS },
  }));

  console.log(`\n[probe] DONE in ${durationSec.toFixed(1)}s`);
  console.log(`[probe] JSON : ${jsonPath}`);
  console.log(`[probe] MD   : ${mdPath}`);
}

main().catch(e => {
  console.error('[probe] fatal:', e);
  process.exit(1);
});
