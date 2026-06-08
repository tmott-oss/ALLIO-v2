/**
 * One-time recovery: clears stale agent_distributed_locks and resets stuck
 * Playwright-driven tasks (Rupa, Canva, Presentation PDF) so they're picked
 * up by the next scheduler tick. Safe to re-run; idempotent.
 *
 *   pnpm --filter @workspace/api-server exec tsx src/scripts/reset-stuck-playwright-tasks.ts
 */
import { db } from "../db";
import { agentDistributedLocks, agentTasks } from "@shared/schema";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";

const PW_AGENTS = ["RUPA_HEALTH_AGENT", "PRESENTATION_PDF"] as const;

async function main() {
  // 1) Drop expired distributed locks
  const expired = await db
    .delete(agentDistributedLocks)
    .where(lt(agentDistributedLocks.expiresAt, new Date()));
  const expiredCount = (expired as unknown as { rowCount?: number }).rowCount ?? 0;
  console.log(`[reset] Removed ${expiredCount} expired distributed locks`);

  // 2) Drop Playwright-agent locks specifically
  let pwLocksRemoved = 0;
  for (const agent of PW_AGENTS) {
    const pattern = `%${agent.toLowerCase()}%`;
    const r = await db.execute(
      sql`DELETE FROM agent_distributed_locks WHERE resource_id ILIKE ${pattern}`,
    );
    pwLocksRemoved += (r as unknown as { rowCount?: number }).rowCount ?? 0;
  }
  console.log(`[reset] Removed ${pwLocksRemoved} Playwright-agent locks`);

  // 3) Re-queue stuck Playwright tasks (canonical IDs + aliases used in real
  //    dispatch — DR-TRIAGE via Rupa path). Canva path retired.
  const ALIAS_AGENT_IDS = [
    ...PW_AGENTS,
    "RUPA",
    "DR-TRIAGE",
  ] as string[];
  const stuck = await db
    .select()
    .from(agentTasks)
    .where(
      and(
        inArray(agentTasks.agentId, ALIAS_AGENT_IDS),
        or(eq(agentTasks.status, "in_progress"), eq(agentTasks.status, "failed")),
      ),
    );

  let resetCount = 0;
  for (const t of stuck) {
    await db
      .update(agentTasks)
      .set({
        status: "pending",
        progress: 0,
        retryCount: 0,
        nextRetryAt: null,
        errorLog: `Reset by reset-stuck-playwright-tasks at ${new Date().toISOString()}`,
      })
      .where(eq(agentTasks.id, t.id));
    resetCount++;
    console.log(`[reset]   re-queued ${t.agentId} task ${t.id} (${t.title})`);
  }
  console.log(`[reset] Re-queued ${resetCount} Playwright tasks`);

  // 4) Targeted handoff cleanup: clear stuck "Process handoff from FORGE"
  //    lead-engineer tasks that the task brief explicitly called out.
  const handoffResult: any = await db.execute(sql`
    UPDATE agent_tasks
       SET status      = 'pending',
           progress    = 0,
           retry_count = 0,
           next_retry_at = NULL,
           error_log   = ${`Reset stuck FORGE handoff by reset-stuck-playwright-tasks at ${new Date().toISOString()}`}
     WHERE agent_id = 'lead-engineer'
       AND title ILIKE '%Process handoff from FORGE%'
       AND status IN ('in_progress', 'failed')
  `);
  const handoffCount = handoffResult?.rowCount ?? 0;
  console.log(`[reset] Re-queued ${handoffCount} stuck "Process handoff from FORGE" lead-engineer tasks`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[reset] FAILED", err);
    process.exit(1);
  });
