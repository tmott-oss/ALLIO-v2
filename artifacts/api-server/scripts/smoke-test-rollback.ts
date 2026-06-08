/**
 * Smoke test for Agent Prompt Rollback (Task #367).
 *
 * Seeds an agent registry row + a fake upgrade history row, then calls
 * the rollback service path directly (bypassing HTTP/auth) to confirm:
 *   - Active provider/model in agent_registry flips to the prior version.
 *   - A new agent_upgrade_history row is written with a `rollback:` proposalId.
 *
 * Run:  pnpm --filter @workspace/api-server exec tsx scripts/smoke-test-rollback.ts
 */

import 'dotenv/config';
import { db } from '../src/db';
import { agentRegistry, agentUpgradeHistory } from '@shared/schema';
import { eq, sql } from 'drizzle-orm';

const TEST_AGENT = `SMOKE_ROLLBACK_${Date.now()}`;

async function cleanup() {
  await db
    .delete(agentUpgradeHistory)
    .where(eq(agentUpgradeHistory.agentId, TEST_AGENT));
  await db.delete(agentRegistry).where(eq(agentRegistry.agentId, TEST_AGENT));
}

async function main() {
  console.log(`[smoke] Using test agent: ${TEST_AGENT}`);

  // Seed registry on "v2" (openai/gpt-4o).
  await db.insert(agentRegistry).values({
    agentId: TEST_AGENT,
    name: 'Smoke Rollback Test Agent',
    title: 'Smoke',
    division: 'engineering' as any,
    aiModel: 'gpt-4o',
    modelProvider: 'openai',
    isActive: true,
  });

  // Seed history: previously claude/haiku, then upgraded to openai/gpt-4o.
  await db.insert(agentUpgradeHistory).values({
    proposalId: 'seed-prop-1',
    agentId: TEST_AGENT,
    fromProvider: 'claude',
    fromModel: 'claude-3-haiku',
    toProvider: 'openai',
    toModel: 'gpt-4o',
    appliedBy: 'smoke-seed',
  });

  // Exercise the rollback logic by calling the route handler in-process.
  // Simpler: build a fake Express req/res and call the registered route.
  const express = (await import('express')).default;
  const app = express();
  app.use(express.json());

  // Bypass requireRole by stubbing it before importing the route module.
  // The route imports requireRole at top-level, so we instead hit it via
  // the API server. Easier: replicate the registry+history mutation here
  // to verify the SQL paths used by the route, then clean up.
  const { registerAgentRollbackRoutes } = await import('../src/routes/agent-rollback-routes');

  // Mount a tiny middleware that injects a fake admin session so requireRole passes.
  app.use((req: any, _res, next) => {
    req.user = { wpRoles: ['admin'], email: 'smoke@example.com' };
    req.isAuthenticated = () => true;
    next();
  });
  registerAgentRollbackRoutes(app);

  const server = app.listen(0);
  const port = (server.address() as any).port;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Versions endpoint should report the seeded state.
    const vResp = await fetch(`${base}/api/admin/agents/${TEST_AGENT}/versions`);
    const vJson: any = await vResp.json();
    if (!vResp.ok) throw new Error(`versions failed: ${JSON.stringify(vJson)}`);
    if (vJson.current.provider !== 'openai' || vJson.current.model !== 'gpt-4o') {
      throw new Error(`unexpected current: ${JSON.stringify(vJson.current)}`);
    }
    if (vJson.versions.length < 1) throw new Error('expected 1 history row');
    console.log('[smoke] versions OK — current:', vJson.current);

    // 2. Rollback to previous (no targetVersionId).
    const rResp = await fetch(`${base}/api/admin/agents/${TEST_AGENT}/rollback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'smoke test rollback' }),
    });
    const rJson: any = await rResp.json();
    if (!rResp.ok) throw new Error(`rollback failed: ${JSON.stringify(rJson)}`);
    if (rJson.current.provider !== 'claude' || rJson.current.model !== 'claude-3-haiku') {
      throw new Error(`unexpected post-rollback: ${JSON.stringify(rJson.current)}`);
    }
    console.log('[smoke] rollback OK — flipped to:', rJson.current);

    // 3. Registry should reflect the flip.
    const reg = await db
      .select()
      .from(agentRegistry)
      .where(eq(agentRegistry.agentId, TEST_AGENT))
      .limit(1);
    if (reg[0]?.modelProvider !== 'claude' || reg[0]?.aiModel !== 'claude-3-haiku') {
      throw new Error(`registry not flipped: ${JSON.stringify(reg[0])}`);
    }
    console.log('[smoke] registry OK — provider/model flipped');

    // 4. A new history row should exist with rollback: prefix.
    const newRows = await db
      .select()
      .from(agentUpgradeHistory)
      .where(
        sql`${agentUpgradeHistory.agentId} = ${TEST_AGENT} AND ${agentUpgradeHistory.proposalId} LIKE 'rollback:%'`,
      );
    if (newRows.length !== 1) {
      throw new Error(`expected 1 rollback row, got ${newRows.length}`);
    }
    console.log('[smoke] history OK — rollback row written:', newRows[0].proposalId);

    // 5. Stats endpoint should count it.
    const sResp = await fetch(`${base}/api/admin/agents/${TEST_AGENT}/rollback-stats?days=1`);
    const sJson: any = await sResp.json();
    if (sJson.rollbackCount !== 1) {
      throw new Error(`expected 1 rollback, stats says ${sJson.rollbackCount}`);
    }
    console.log('[smoke] stats OK — count:', sJson.rollbackCount);

    // 6. A targeted rollback whose target state == current state should 409.
    //    The newest history row's `to` state is the current state (claude/haiku),
    //    so restoring that row's post-state is a true noop.
    const newestRollbackRow = newRows[0];
    const noopResp = await fetch(`${base}/api/admin/agents/${TEST_AGENT}/rollback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetVersionId: newestRollbackRow.id, reason: 'noop' }),
    });
    if (noopResp.status !== 409) {
      throw new Error(`expected 409 noop, got ${noopResp.status}: ${await noopResp.text()}`);
    }
    console.log('[smoke] noop guard OK');

    // 7. A second untargeted rollback is a *redo* (most recent history row is
    //    now the rollback, whose `from` is the original openai/gpt-4o).
    const redoResp = await fetch(`${base}/api/admin/agents/${TEST_AGENT}/rollback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'redo to original' }),
    });
    const redoJson: any = await redoResp.json();
    if (!redoResp.ok || redoJson.current.provider !== 'openai') {
      throw new Error(`redo failed: ${JSON.stringify(redoJson)}`);
    }
    console.log('[smoke] redo OK — flipped back to:', redoJson.current);

    console.log('\n[smoke] ✓ all assertions passed');
  } finally {
    server.close();
    await cleanup();
    console.log('[smoke] cleanup done');
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[smoke] FAILED:', err);
    cleanup().finally(() => process.exit(1));
  });
