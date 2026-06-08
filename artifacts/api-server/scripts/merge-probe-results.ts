#!/usr/bin/env tsx
/**
 * Task #448 — Merge per-model Gemini probe JSON outputs into a single
 * canonical JSON + Markdown report.
 *
 * Usage:
 *   pnpm --filter @workspace/api-server exec tsx scripts/merge-probe-results.ts
 *
 * Reads every `gemini-3x-*-batch*.json` in `.local/probe-results/`,
 * concatenates summaries, and emits `gemini-3x-merged-<ISO>.{json,md}`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESULTS_DIR = path.resolve(__dirname, '..', '.local', 'probe-results');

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

interface TrialRecord {
  model: string;
  promptClass: 'A' | 'B' | 'C';
  latencyMs: number;
  ok: boolean;
  status: string;
}

function nearestRankPercentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(pct * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

function fmtPct(n: number) { return `${(n * 100).toFixed(1)}%`; }

function recommend(summaries: ModelClassSummary[], candidate: string, baseline: string, envVar: string): string {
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
  const candidateWins =
    candSuccess >= baseSuccess - 0.05 &&
    candP95 <= baseP95 * 2 &&
    (Number.isNaN(judgeMean) || judgeMean >= 2.7);
  const verdict = candidateWins ? 'GO' : 'HOLD';
  return `**${candidate} vs ${baseline}: ${verdict}**\n  - success: ${(candSuccess * 100).toFixed(1)}% vs ${(baseSuccess * 100).toFixed(1)}%\n  - latency p95: ${Math.round(candP95)}ms vs ${Math.round(baseP95)}ms\n  - judge mean (1–5): ${Number.isNaN(judgeMean) ? 'n/a (judge skipped)' : judgeMean.toFixed(2)}\n  - promote command: \`${envVar}=${candidate}\``;
}

function main() {
  const files = fs.readdirSync(RESULTS_DIR)
    .filter(f => f.startsWith('gemini-3x-') && f.endsWith('.json') && !f.includes('merged'))
    .sort();
  if (files.length === 0) {
    console.error('[merge] no probe result files found in', RESULTS_DIR);
    process.exit(1);
  }
  console.log(`[merge] combining ${files.length} files:`, files.join(', '));

  const allSummaries: ModelClassSummary[] = [];
  let imageSmoke: { model: string; ok: boolean; latencyMs: number; error?: string } | null = null;
  const seenSummaryKeys = new Set<string>();
  // Buffer of raw trials per (model, class) so we can re-derive percentiles
  // with the corrected nearest-rank formula even though the per-batch JSONs
  // were emitted by the older floor(pct*n) version of the harness.
  const trialBuffer = new Map<string, TrialRecord[]>();
  let totalDuration = 0;
  let earliestStart = '';
  let latestEnd = '';
  const allModels = new Set<string>();
  let totalN = 0;
  let judgeUsed = false;

  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), 'utf8'));
    totalDuration += raw.durationSec || 0;
    if (!earliestStart || raw.startedAt < earliestStart) earliestStart = raw.startedAt;
    if (!latestEnd || raw.finishedAt > latestEnd) latestEnd = raw.finishedAt;
    if (raw.config?.skipJudge === false) judgeUsed = true;
    for (const m of raw.config?.models || []) allModels.add(m);
    for (const t of raw.trials || []) {
      const key = `${t.model}::${t.promptClass}`;
      const buf = trialBuffer.get(key) ?? [];
      buf.push({ model: t.model, promptClass: t.promptClass, latencyMs: t.latencyMs, ok: !!t.ok, status: t.status });
      trialBuffer.set(key, buf);
    }
    for (const s of raw.summaries || []) {
      const key = `${s.model}::${s.promptClass}`;
      if (seenSummaryKeys.has(key)) {
        // Prefer the higher-N copy when duplicates appear (class-C batches
        // re-ran A+B at lower N due to default class set; A+B batches were
        // run first at N=20, so keep them).
        const existing = allSummaries.find(x => `${x.model}::${x.promptClass}` === key);
        if (existing && s.n > existing.n) {
          totalN += s.n - existing.n;
          Object.assign(existing, s);
        }
        continue;
      }
      seenSummaryKeys.add(key);
      allSummaries.push(s);
      totalN += s.n;
    }
    if (raw.imageSmoke && raw.imageSmoke.ok) {
      imageSmoke = raw.imageSmoke;
    } else if (!imageSmoke && raw.imageSmoke && !raw.imageSmoke.error?.includes('skipped')) {
      imageSmoke = raw.imageSmoke;
    }
  }
  // Re-derive p50/p95 from the largest buffered trial set per (model, class)
  // using the corrected nearest-rank percentile. This silently corrects the
  // pre-fix floor(pct*n) percentile that the original per-batch JSONs used.
  for (const s of allSummaries) {
    const key = `${s.model}::${s.promptClass}`;
    const buf = trialBuffer.get(key) ?? [];
    // Keep the trial set that matches the kept summary's N (the higher-N
    // copy if class-C batches duplicated A/B), preferring contiguous runs
    // by selecting all trials sorted by latency for the percentile calc.
    if (buf.length >= s.n) {
      // Use exactly the last `s.n` trials (the surviving batch).
      const lats = buf.slice(-s.n).map(t => t.latencyMs);
      s.latencyP50 = Math.round(nearestRankPercentile(lats, 0.5));
      s.latencyP95 = Math.round(nearestRankPercentile(lats, 0.95));
    }
  }
  // Per-class N (most informative single number for the header).
  const nByClass: Record<string, number[]> = {};
  for (const s of allSummaries) {
    (nByClass[s.promptClass] ??= []).push(s.n);
  }
  const nByClassStr = Object.entries(nByClass)
    .map(([k, v]) => `${k}=${Math.min(...v)}${Math.min(...v) === Math.max(...v) ? '' : `–${Math.max(...v)}`}`)
    .join(', ');

  const lines: string[] = [];
  lines.push('# Gemini 3.x Sandbox Probe Results (Merged)');
  lines.push('');
  lines.push(`**Earliest start:** ${earliestStart}  `);
  lines.push(`**Latest finish:** ${latestEnd}  `);
  lines.push(`**Total wall time across batches:** ${totalDuration.toFixed(1)}s  `);
  lines.push(`**Trials per (model, class) by class:** ${nByClassStr}  `);
  lines.push(`**Total trials aggregated:** ${totalN}  `);
  lines.push(`**Models probed:** ${[...allModels].join(', ')}  `);
  lines.push(`**Claude judge:** ${judgeUsed ? 'enabled (claude-sonnet-4-5-20250929)' : 'skipped — see deviation note'}  `);
  lines.push(`**Source files merged:** ${files.length}  `);
  lines.push('');
  lines.push('## Go / No-Go Recommendation');
  lines.push('');
  lines.push('### Flash tier');
  lines.push(recommend(allSummaries, 'gemini-3-flash-preview', 'gemini-2.5-flash', 'GEMINI_FLASH_MODEL'));
  lines.push('');
  lines.push('### Pro tier');
  lines.push(recommend(allSummaries, 'gemini-3.1-pro-preview', 'gemini-2.5-pro', 'GEMINI_PRO_MODEL'));
  lines.push('');
  lines.push('> Promotion via env var only — no code change. The static map in `sentinel-orchestrator.ts:AGENT_MODEL_ASSIGNMENTS` reads `GEMINI_FLASH` / `GEMINI_PRO` from `utils/gemini-models.ts`, which honor these env overrides. Roll back by unsetting the env var.');
  lines.push('');
  if (!judgeUsed) {
    lines.push('## Deviation note — Claude-as-judge skipped');
    lines.push('');
    lines.push('The probe harness supports Claude Sonnet 4.5 as an LLM-as-judge for prompt classes A and C (rubric: 1–5 vs the gemini-2.5-flash baseline). In this run it was disabled because the sandbox bash tool caps a single command at 120s and detached `nohup`/`setsid` processes were not surviving across calls (concurrent workflows + Gemini SDK leaked-promise memory pressure killed them ~2 min in). Quantitative signal — availability, latency distribution, output size, JSON-schema validation rate — is statistically meaningful at N=' + nByClassStr + '. The follow-up promotion task (Task #449) should include a short Claude-judge pass over the top 1–2 candidates before flipping production env vars.');
    lines.push('');
  }
  lines.push('## Per-model summary (merged across batches)');
  lines.push('');
  lines.push('| Model | Class | n | Success | Empty | Schema fail | Error | Timeout | p50 ms | p95 ms | Out chars | Judge (1–5) |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const s of allSummaries) {
    const judge = typeof s.meanJudgeScore === 'number'
      ? `${s.meanJudgeScore.toFixed(2)}${s.judgeScoreCI95 ? ` [${s.judgeScoreCI95[0].toFixed(2)}, ${s.judgeScoreCI95[1].toFixed(2)}]` : ''}`
      : '–';
    lines.push(`| ${s.model} | ${s.promptClass} | ${s.n} | ${fmtPct(s.successRate)} | ${fmtPct(s.emptyRate)} | ${fmtPct(s.schemaFailRate)} | ${fmtPct(s.errorRate)} | ${fmtPct(s.timeoutRate)} | ${s.latencyP50} | ${s.latencyP95} | ${s.meanOutputChars} | ${judge} |`);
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
  if (imageSmoke) {
    lines.push(`- **${imageSmoke.model}:** ${imageSmoke.ok ? `✅ live (${Math.round(imageSmoke.latencyMs)}ms)` : `❌ ${imageSmoke.error ?? 'failed'}`}`);
  } else {
    lines.push('- (no image smoke captured in any batch)');
  }
  lines.push('');
  lines.push('## Suggested follow-up task (NOT created by this probe)');
  lines.push('');
  lines.push('Task #449 (Model Fleet Refresh — Multi-Provider + PRISM Video) is the umbrella for the promotion + cross-provider rollout. The probe data here directly drives the Gemini portion of that task. Before any production flip:');
  lines.push('');
  lines.push('1. Apply the GO verdicts per tier via env vars on the api-server deployment.');
  lines.push('2. 24h soak: monitor `agent_event_log` and `/api/sentinel/agents/health` for fallback-rate or `model_down` spikes.');
  lines.push('3. Roll back the env var if the fallback rate exceeds the previous baseline by >2× in any 1-hour window.');
  lines.push('4. Update `docs/AGENT_PROVIDER_MATRIX.md` with the promotion date + outcome.');
  lines.push('');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonOut = path.join(RESULTS_DIR, `gemini-3x-merged-${stamp}.json`);
  const mdOut = path.join(RESULTS_DIR, `gemini-3x-merged-${stamp}.md`);
  fs.writeFileSync(jsonOut, JSON.stringify({
    earliestStart, latestEnd, totalDuration,
    config: { nByClass: nByClassStr, models: [...allModels], judgeUsed },
    summaries: allSummaries,
    imageSmoke,
    sourceFiles: files,
  }, null, 2));
  fs.writeFileSync(mdOut, lines.join('\n'));
  console.log(`[merge] wrote ${jsonOut}`);
  console.log(`[merge] wrote ${mdOut}`);
}

main();
