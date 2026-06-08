/**
 * Migration: deactivate the two vestigial, profile-only agents that were never
 * wired into the runtime (no entry in AGENT_MODEL_ASSIGNMENTS, no UI, no
 * services). Idempotent — safe to re-run; only writes rows not already inactive.
 *
 *   - ANTIGRAVITY: retired in Task #376 (DAEDALUS took over engineering lead);
 *     re-introduced as a profile-only entry during the #472 roster
 *     reconciliation. OPENCLAW now covers the VPS/Trustee-proxy surface.
 *   - DR-BAKER ("Triage & Clinical Director"): duplicated DR-TRIAGE, the real
 *     member-facing diagnostics agent. Profile-only; never model-assigned.
 *
 * DR-TRIAGE (support division, Claude Sonnet 4.5) is the canonical triage agent
 * and is intentionally left untouched.
 *
 * Run:
 *   pnpm --filter @workspace/api-server exec tsx scripts/migrations/retire-vestigial-agents.ts
 */

import { db } from '../../src/db';
import { agentRegistry } from '@shared/schema';
import { inArray, sql } from 'drizzle-orm';

const RETIRE_IDS = ['ANTIGRAVITY', 'DR-BAKER'];

async function run(): Promise<void> {
  const summary: Record<string, unknown> = {};

  const existing = await db
    .select()
    .from(agentRegistry)
    .where(inArray(agentRegistry.agentId, RETIRE_IDS));

  const toDeactivate = existing.filter((r) => r.isActive !== false).map((r) => r.agentId);

  if (toDeactivate.length > 0) {
    await db
      .update(agentRegistry)
      .set({ isActive: false, updatedAt: new Date() })
      .where(inArray(agentRegistry.agentId, toDeactivate));
  }

  summary.deactivated = toDeactivate;
  summary.alreadyInactive = existing
    .filter((r) => r.isActive === false)
    .map((r) => r.agentId);
  summary.notPresent = RETIRE_IDS.filter((id) => !existing.some((r) => r.agentId === id));

  const counts = await db.execute(
    sql`SELECT count(*)::int AS active FROM agent_registry WHERE is_active = true`,
  );
  summary.activeAgentCount = ((counts as any).rows ?? counts)[0]?.active ?? 'unknown';

  console.log('[retire-vestigial-agents]', JSON.stringify(summary, null, 2));
}

run()
  .then(() => {
    setTimeout(() => process.exit(0), 100);
  })
  .catch((err) => {
    console.error('[retire-vestigial-agents] FAILED:', err);
    process.exit(1);
  });
