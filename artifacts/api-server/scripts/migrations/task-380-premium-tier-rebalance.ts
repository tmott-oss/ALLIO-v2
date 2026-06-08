/**
 * Task #380 migration: rebalance every active agent onto the
 * premium-tier model appropriate for its division and specialty.
 *
 * Tier rules (Trustee-approved 2026-05-21):
 *   - claude/claude-sonnet-4-5-20250929 → reasoning, code, legal,
 *     protocol generation, strategic orchestration, division leads
 *   - openai/gpt-4o                      → tool-heavy integrations
 *     (Gmail / Calendar / Drive / SignNow / multi-API workflows)
 *   - gemini/gemini-2.5-pro              → member-facing chat &
 *     light reasoning (premium Gemini without thinking-mode burn)
 *   - nano-banana-pro-preview            → image generation (kept)
 *   - research APIs (pubmed/semantic_scholar/openalex) → kept
 *
 * Idempotent: only writes rows whose (provider, model) differ from
 * the target, and only inserts agent_upgrade_history rows whose
 * proposal_id is not already present.
 *
 * Run:
 *   pnpm --filter @workspace/api-server exec \
 *     tsx scripts/migrations/task-380-premium-tier-rebalance.ts
 */

import { db } from '../../src/db';
import { agentRegistry, agentUpgradeHistory } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';

type Target = { provider: string; model: string };

const CLAUDE: Target = { provider: 'claude', model: 'claude-sonnet-4-5-20250929' };
const GPT4O: Target = { provider: 'openai', model: 'gpt-4o' };
const GEMINI_PRO: Target = { provider: 'gemini', model: 'gemini-2.5-pro' };

// agent_id -> target tier. Agents not listed here are intentionally
// left untouched (already premium, image gen, or research APIs).
const TARGETS: Record<string, Target> = {
  // Executive
  ATHENA: CLAUDE,        // division lead, comms strategy
  HERMES: GPT4O,         // Gmail/Calendar/Drive/Meet tool use
  OPENCLAW: CLAUDE,      // Trustee oversight bridge
  SENTINEL: CLAUDE,      // strategic coordination & orchestration

  // Marketing
  MUSE: CLAUDE,          // division lead, content strategy
  AURORA: GEMINI_PRO,    // visualization
  PRISM: CLAUDE,         // normalize openrouter→direct claude

  // Legal
  GAVEL: CLAUDE,         // legal enforcement must match peer legal agents
  SCRIBE: GPT4O,         // SignNow + document workflow integration

  // Engineering
  FORGE: CLAUDE,         // division lead (figurehead) must be premium
  ARACHNE: CLAUDE,       // responsive design / animation code
  ARCHITECT: CLAUDE,     // semantic markup / a11y code
  MERCURY: CLAUDE,       // crypto regulation reasoning
  NEXUS: CLAUDE,         // cloud / DevOps
  RONIN: CLAUDE,         // payment-rail security reasoning
  SERPENS: CLAUDE,       // data pipelines / backend automation

  // Science
  'DR-FORMULA': CLAUDE,  // FFPMA flagship — patient protocol generation
  ENTHEOS: GEMINI_PRO,
  MICROBIA: GEMINI_PRO,
  RESONANCE: GEMINI_PRO,
  SYNTHESIS: GEMINI_PRO,
  TERRA: GEMINI_PRO,

  // Support — member-facing chat
  'ALLIO-SUPPORT': GEMINI_PRO,
  CHIRO: GEMINI_PRO,
  DIANE: GEMINI_PRO,
  'MAX-MINERAL': GEMINI_PRO,
  PAT: GEMINI_PRO,
  PETE: GEMINI_PRO,
  SAM: GEMINI_PRO,
};

async function run(): Promise<void> {
  const rows = await db
    .select({
      agentId: agentRegistry.agentId,
      provider: agentRegistry.modelProvider,
      model: agentRegistry.aiModel,
      isActive: agentRegistry.isActive,
    })
    .from(agentRegistry);

  const byId = new Map(rows.map((r) => [r.agentId, r]));
  const updated: string[] = [];
  const skipped: string[] = [];
  const missing: string[] = [];

  for (const [agentId, target] of Object.entries(TARGETS)) {
    const current = byId.get(agentId);
    if (!current) {
      missing.push(agentId);
      continue;
    }
    if (!current.isActive) {
      skipped.push(`${agentId} (inactive)`);
      continue;
    }
    if (current.provider === target.provider && current.model === target.model) {
      skipped.push(`${agentId} (already on ${target.provider}/${target.model})`);
      continue;
    }

    const proposalId = `task-380:${agentId.toLowerCase()}:${target.provider}-${target.model}`;
    const existingHistory = await db
      .select()
      .from(agentUpgradeHistory)
      .where(eq(agentUpgradeHistory.proposalId, proposalId))
      .limit(1);

    await db
      .update(agentRegistry)
      .set({
        modelProvider: target.provider,
        aiModel: target.model,
        updatedAt: new Date(),
      })
      .where(eq(agentRegistry.agentId, agentId));

    if (!existingHistory[0]) {
      await db.insert(agentUpgradeHistory).values({
        id: randomUUID(),
        proposalId,
        agentId,
        fromProvider: current.provider,
        fromModel: current.model,
        toProvider: target.provider,
        toModel: target.model,
        appliedBy: 'task-380-migration',
        appliedAt: new Date(),
      });
    }
    updated.push(
      `${agentId}: ${current.provider}/${current.model} → ${target.provider}/${target.model}`,
    );
  }

  const counts = await db.execute(
    sql`SELECT count(*)::int AS active FROM agent_registry WHERE is_active = true`,
  );
  const activeCount = (counts.rows ?? counts)[0]?.active ?? 'unknown';

  console.log('[task-380-migration]', JSON.stringify({
    updated,
    skipped,
    missing,
    activeAgentCount: activeCount,
  }, null, 2));

  if (missing.length > 0) {
    process.exitCode = 1;
  }
}

run()
  .then(() => setTimeout(() => process.exit(process.exitCode ?? 0), 100))
  .catch((err) => {
    console.error('[task-380-migration] FAILED:', err);
    process.exit(1);
  });
