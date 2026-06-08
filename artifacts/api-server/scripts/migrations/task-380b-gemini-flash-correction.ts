/**
 * Task #380b: correct the 13 chat agents that Task #380 moved to
 * gemini-2.5-pro back to gemini-3.5-flash.
 *
 * Root cause: gemini-2.5-pro returns empty text on the boot self-test
 * probe (same failure mode previously documented for DR-FORMULA and
 * gemini-3.1-pro-preview in Task #339). All 13 agents flipped to
 * model_down within 30s of restart.
 *
 * gemini-3.5-flash is Google's current flagship reasoning model with
 * thinking-mode enabled by default — premium tier at high efficiency,
 * which is the exact directive that drove Task #380. Reverting the
 * chat-tier agents to it preserves the premium-only policy while
 * keeping every agent actually reachable.
 *
 * Run:
 *   pnpm --filter @workspace/api-server exec \
 *     tsx scripts/migrations/task-380b-gemini-flash-correction.ts
 */

import { db } from '../../src/db';
import { agentRegistry, agentUpgradeHistory } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const TARGET = { provider: 'gemini', model: 'gemini-3.5-flash' };

const AGENTS = [
  'AURORA',
  'RESONANCE',
  'SYNTHESIS',
  'TERRA',
  'MICROBIA',
  'ENTHEOS',
  'DIANE',
  'PETE',
  'SAM',
  'PAT',
  'MAX-MINERAL',
  'ALLIO-SUPPORT',
  'CHIRO',
];

async function run(): Promise<void> {
  const updated: string[] = [];
  const skipped: string[] = [];

  for (const agentId of AGENTS) {
    const rows = await db
      .select()
      .from(agentRegistry)
      .where(eq(agentRegistry.agentId, agentId))
      .limit(1);
    const current = rows[0];
    if (!current) {
      skipped.push(`${agentId} (missing)`);
      continue;
    }
    if (
      current.modelProvider === TARGET.provider &&
      current.aiModel === TARGET.model
    ) {
      skipped.push(`${agentId} (already on ${TARGET.provider}/${TARGET.model})`);
      continue;
    }
    const proposalId = `task-380b:${agentId.toLowerCase()}:gemini-3.5-flash`;
    const existing = await db
      .select()
      .from(agentUpgradeHistory)
      .where(eq(agentUpgradeHistory.proposalId, proposalId))
      .limit(1);
    await db
      .update(agentRegistry)
      .set({
        modelProvider: TARGET.provider,
        aiModel: TARGET.model,
        updatedAt: new Date(),
      })
      .where(eq(agentRegistry.agentId, agentId));
    if (!existing[0]) {
      await db.insert(agentUpgradeHistory).values({
        id: randomUUID(),
        proposalId,
        agentId,
        fromProvider: current.modelProvider,
        fromModel: current.aiModel,
        toProvider: TARGET.provider,
        toModel: TARGET.model,
        appliedBy: 'task-380b-correction',
        appliedAt: new Date(),
      });
    }
    updated.push(
      `${agentId}: ${current.modelProvider}/${current.aiModel} → ${TARGET.provider}/${TARGET.model}`,
    );
  }

  const counts = await db.execute(
    sql`SELECT count(*)::int AS active FROM agent_registry WHERE is_active = true`,
  );
  console.log('[task-380b-correction]', JSON.stringify({
    updated,
    skipped,
    activeAgentCount: (counts.rows ?? counts)[0]?.active ?? 'unknown',
  }, null, 2));
}

run()
  .then(() => setTimeout(() => process.exit(0), 100))
  .catch((err) => {
    console.error('[task-380b-correction] FAILED:', err);
    process.exit(1);
  });
