/**
 * Task #376 migration: deterministically retire ANTIGRAVITY and promote
 * DAEDALUS to Claude Sonnet 4.5 in the agent registry. Idempotent — safe
 * to re-run; only writes rows that aren't already in the target state.
 *
 * Records rollback rows in `agent_upgrade_history` with sentinel
 * proposal IDs so the Task #367 rollback UI can revert in one tap.
 *
 * Run:
 *   pnpm --filter @workspace/api-server exec tsx scripts/migrations/task-376-retire-antigravity.ts
 */

import { db } from '../../src/db';
import { agentRegistry, agentUpgradeHistory } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'crypto';

const DAEDALUS_TARGET = {
  provider: 'claude',
  model: 'claude-sonnet-4-5-20250929',
  specialty:
    'System architecture, full-stack development, technical vision, cross-division code & knowledge-base implementation',
};

const DAEDALUS_PREVIOUS = { provider: 'openai', model: 'gpt-4o' };
const ANTIGRAVITY_PREVIOUS = {
  provider: 'openrouter',
  model: 'deepseek/deepseek-chat-v3-0324',
};

const PROMOTE_PROPOSAL_ID = 'promote:daedalus:sonnet-4.5';
const RETIRE_PROPOSAL_ID = 'retire:antigravity';

async function run(): Promise<void> {
  const summary: Record<string, unknown> = {};

  // 1. Deactivate ANTIGRAVITY
  const antigravity = await db
    .select()
    .from(agentRegistry)
    .where(eq(agentRegistry.agentId, 'ANTIGRAVITY'))
    .limit(1);
  if (antigravity[0] && antigravity[0].isActive !== false) {
    await db
      .update(agentRegistry)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(agentRegistry.agentId, 'ANTIGRAVITY'));
    summary.antigravityDeactivated = true;
  } else {
    summary.antigravityDeactivated = false;
    summary.antigravityNote = antigravity[0]
      ? 'already inactive'
      : 'row not present';
  }

  // 2. Promote DAEDALUS
  const daedalus = await db
    .select()
    .from(agentRegistry)
    .where(eq(agentRegistry.agentId, 'DAEDALUS'))
    .limit(1);
  if (!daedalus[0]) {
    throw new Error('DAEDALUS row missing from agent_registry — cannot promote');
  }
  const needsPromotion =
    daedalus[0].modelProvider !== DAEDALUS_TARGET.provider ||
    daedalus[0].aiModel !== DAEDALUS_TARGET.model ||
    !(daedalus[0].specialty ?? '').includes('cross-division');
  if (needsPromotion) {
    await db
      .update(agentRegistry)
      .set({
        modelProvider: DAEDALUS_TARGET.provider,
        aiModel: DAEDALUS_TARGET.model,
        specialty: DAEDALUS_TARGET.specialty,
        updatedAt: new Date(),
      })
      .where(eq(agentRegistry.agentId, 'DAEDALUS'));
    summary.daedalusPromoted = true;
  } else {
    summary.daedalusPromoted = false;
    summary.daedalusNote = 'already on Sonnet 4.5 with cross-division specialty';
  }

  // 3. Insert rollback rows (skip if proposal_id already recorded)
  const inserts: Array<typeof agentUpgradeHistory.$inferInsert> = [];
  const existingPromote = await db
    .select()
    .from(agentUpgradeHistory)
    .where(eq(agentUpgradeHistory.proposalId, PROMOTE_PROPOSAL_ID))
    .limit(1);
  if (!existingPromote[0]) {
    inserts.push({
      id: randomUUID(),
      proposalId: PROMOTE_PROPOSAL_ID,
      agentId: 'DAEDALUS',
      fromProvider: DAEDALUS_PREVIOUS.provider,
      fromModel: DAEDALUS_PREVIOUS.model,
      toProvider: DAEDALUS_TARGET.provider,
      toModel: DAEDALUS_TARGET.model,
      appliedBy: 'task-376-migration',
      appliedAt: new Date(),
    });
  }
  const existingRetire = await db
    .select()
    .from(agentUpgradeHistory)
    .where(eq(agentUpgradeHistory.proposalId, RETIRE_PROPOSAL_ID))
    .limit(1);
  if (!existingRetire[0]) {
    inserts.push({
      id: randomUUID(),
      proposalId: RETIRE_PROPOSAL_ID,
      agentId: 'ANTIGRAVITY',
      fromProvider: ANTIGRAVITY_PREVIOUS.provider,
      fromModel: ANTIGRAVITY_PREVIOUS.model,
      toProvider: ANTIGRAVITY_PREVIOUS.provider,
      toModel: ANTIGRAVITY_PREVIOUS.model,
      appliedBy: 'task-376-migration',
      appliedAt: new Date(),
    });
  }
  if (inserts.length > 0) {
    await db.insert(agentUpgradeHistory).values(inserts);
  }
  summary.upgradeHistoryInserts = inserts.length;

  const counts = await db.execute(
    sql`SELECT count(*)::int AS active FROM agent_registry WHERE is_active = true`,
  );
  summary.activeAgentCount = (counts.rows ?? counts)[0]?.active ?? 'unknown';

  console.log('[task-376-migration]', JSON.stringify(summary, null, 2));
}

run()
  .then(() => {
    setTimeout(() => process.exit(0), 100);
  })
  .catch((err) => {
    console.error('[task-376-migration] FAILED:', err);
    process.exit(1);
  });
