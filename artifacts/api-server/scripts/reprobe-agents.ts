/**
 * One-shot operator script: re-run the boot self-test and persist results.
 *
 * Mirrors POST /api/sentinel/agents/health but skips the HTTP auth layer
 * so it can be invoked from `tsx` in CI / on-call to verify a model bump.
 *
 * Usage: pnpm --filter @workspace/api-server exec tsx scripts/reprobe-agents.ts
 */

import { SentinelOrchestrator } from '../src/services/sentinel-orchestrator';

async function main() {
  const orch = new SentinelOrchestrator();
  const t0 = Date.now();
  const result = await orch.reprobeAndPersist();
  const took = ((Date.now() - t0) / 1000).toFixed(1);

  const liveProviders = Object.entries(result.probes).filter(([, p]) => p.usable).map(([k]) => k);
  const failingProviders = Object.entries(result.probes).filter(([, p]) => !p.usable);

  console.log(`\n=== REPROBE COMPLETE in ${took}s ===`);
  console.log(`Total agents: ${result.total}`);
  console.log(`Activated (were inactive, now active): ${result.activated.length}`);
  if (result.activated.length > 0) console.log(`  ${result.activated.join(', ')}`);
  console.log(`Still offline: ${result.offline.length}`);
  for (const o of result.offline) console.log(`  - ${o.agentId} (${o.provider}): ${o.reason}`);
  console.log(`\nProviders live: ${liveProviders.join(', ') || '(none)'}`);
  for (const [name, p] of failingProviders) {
    console.log(`  ✗ ${name}: ${p.status} — ${p.reason}`);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error('reprobe failed:', e);
  process.exit(1);
});
