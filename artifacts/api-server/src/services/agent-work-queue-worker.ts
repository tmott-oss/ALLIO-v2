/**
 * Phase 2 — agent work queue worker.
 *
 * Single drained worker over `agent_work_queue`. Three valid trigger
 * sources (enforced by the enum on the table): `openclaw_command`,
 * `hermes_drive_event`, `downstream_handoff`. There is intentionally
 * NO `setInterval` here in Phase 2 — `drainOnce()` is called by the
 * bridge after every command enqueue and by tests directly. Phase 3
 * wires the dashboard's autonomous-run buttons to the same entry
 * point. Phase 4 may add a single setTimeout-based wakeup loop as a
 * belt-and-suspenders.
 *
 * Concurrency: each worker invocation takes a Postgres advisory lock
 * keyed on `(agent_id)` so two parallel drains can never run the same
 * agent at the same time. Rows are claimed with a single UPDATE that
 * flips `status='queued'`→`'locked'` only if the row is still queued.
 */
import { db } from '../db';
import {
  agentWorkQueue,
  type AgentWorkQueueRow,
  agentPromises,
} from '@shared/schema';
import { and, asc, eq, sql } from 'drizzle-orm';
import { emitEvent } from './agent-event-emitter';
import { detectBreaches, markAtRisk, markBreached } from './agent-promise-tracker';
import { deliverRunCallback } from './agent-callback-webhook';
import { randomUUID, createHash } from 'crypto';

export type WorkQueueExecutor = (row: AgentWorkQueueRow) => Promise<{
  success: boolean;
  result?: Record<string, unknown>;
  errorMessage?: string;
}>;

export interface DrainOptions {
  /** Max number of rows this drain invocation will attempt. */
  limit?: number;
  /** Optional executor; default no-op succeeds (used by tests + bridge ack-path). */
  executor?: WorkQueueExecutor;
  /** Optional override of the worker tag stamped onto `locked_by`. */
  workerTag?: string;
}

export interface DrainSummary {
  picked: number;
  succeeded: number;
  failed: number;
  skipped: number;
}

const DEFAULT_EXECUTOR: WorkQueueExecutor = async () => ({ success: true });

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export async function drainOnce(opts: DrainOptions = {}): Promise<DrainSummary> {
  const limit = Math.max(1, Math.min(opts.limit ?? 5, 50));
  const executor = opts.executor ?? DEFAULT_EXECUTOR;
  const workerTag = opts.workerTag ?? `worker:${process.pid}:${randomUUID().slice(0, 8)}`;
  const summary: DrainSummary = { picked: 0, succeeded: 0, failed: 0, skipped: 0 };

  // Pure pre-tick: drive at_risk / breached transitions over open promises.
  // Bounded by LIMIT so a backlog can't stall the queue.
  await runPromiseSweep();

  // Priority ordering: urgent → high → normal → low; FIFO within bucket.
  const priorityOrder = sql`CASE ${agentWorkQueue.priority}
    WHEN 'urgent' THEN 1
    WHEN 'high' THEN 2
    WHEN 'normal' THEN 3
    WHEN 'low' THEN 4
    ELSE 5
  END`;

  for (let i = 0; i < limit; i++) {
    // Pull a priority-ordered batch (not just the single top row) so a row
    // whose agent is locked by another concurrent drain can't starve every
    // other queued agent: we walk the batch and claim the first row we can
    // actually lock. This is what lets a "run the whole team" broadcast start
    // every agent instead of stalling behind one busy agent.
    const candidates = await db
      .select({ id: agentWorkQueue.id, agentId: agentWorkQueue.agentId })
      .from(agentWorkQueue)
      .where(eq(agentWorkQueue.status, 'queued'))
      .orderBy(priorityOrder, asc(agentWorkQueue.createdAt))
      .limit(limit);

    if (candidates.length === 0) break;

    // Advisory lock per agent so two drains can't run the same agent.
    let row: AgentWorkQueueRow | undefined;
    let lockKey: number | null = null;
    for (const candidate of candidates) {
      const key = agentLockKey(candidate.agentId);
      const lockResult = await db.execute<{ pg_try_advisory_lock: boolean }>(
        sql`SELECT pg_try_advisory_lock(${key}) as pg_try_advisory_lock`,
      );
      const acquired = Boolean(lockResult.rows?.[0]?.pg_try_advisory_lock);
      if (!acquired) continue;

      // Hold the lock only until claim succeeds; the inner finally releases it
      // on a lost race OR if the claim throws, so the advisory lock can never
      // leak on the pooled session. On success, ownership transfers to the
      // outer processing try/finally below (keepLock=true).
      let keepLock = false;
      try {
        const now = new Date();
        const claimed = await db
          .update(agentWorkQueue)
          .set({ status: 'locked', lockedAt: now, lockedBy: workerTag, updatedAt: now })
          .where(and(eq(agentWorkQueue.id, candidate.id), eq(agentWorkQueue.status, 'queued')))
          .returning();
        if (claimed[0]) {
          row = claimed[0];
          lockKey = key;
          keepLock = true;
        }
      } finally {
        if (!keepLock) {
          await db.execute(sql`SELECT pg_advisory_unlock(${key})`);
        }
      }
      if (lockKey !== null) break;
    }

    if (!row || lockKey === null) {
      // Nothing lockable/claimable this pass — the remaining agents are held
      // by concurrent drains. Stop rather than spin; they finish their own.
      summary.skipped++;
      break;
    }

    try {
      summary.picked++;
      // Optional outbound webhook supplied via the OPENCLAW run-agent command.
      const wqPayload = (row.payload ?? {}) as Record<string, unknown>;
      const callbackUrl =
        typeof wqPayload.callbackUrl === 'string' && wqPayload.callbackUrl.length > 0
          ? wqPayload.callbackUrl
          : null;
      const startedAt = new Date();
      await db
        .update(agentWorkQueue)
        .set({ status: 'running', startedAt, attempts: row.attempts + 1, updatedAt: startedAt })
        .where(eq(agentWorkQueue.id, row.id));

      await emitEvent({
        type: 'agent.run.started',
        sourceAgent: row.agentId,
        priority: row.priority as 'low' | 'normal' | 'high' | 'urgent',
        payload: {
          workItemId: row.id,
          title: row.title,
          correlationId: row.correlationId ?? null,
          promiseId: row.promiseId ?? null,
        },
        idempotency: {
          sourceType: 'agent_work_queue',
          sourceRef: row.id,
          contentHash: sha256(`agent.run.started|${row.id}|${row.attempts + 1}`),
        },
      });

      try {
        const result = await executor(row);
        const completedAt = new Date();
        if (result.success) {
          await db
            .update(agentWorkQueue)
            .set({
              status: 'succeeded',
              completedAt,
              result: (result.result ?? null) as Record<string, unknown> | null,
              updatedAt: completedAt,
            })
            .where(eq(agentWorkQueue.id, row.id));
          summary.succeeded++;
          const emittedCompleted = await emitEvent({
            type: 'agent.run.completed',
            sourceAgent: row.agentId,
            priority: row.priority as 'low' | 'normal' | 'high' | 'urgent',
            payload: {
              workItemId: row.id,
              correlationId: row.correlationId ?? null,
              result: result.result ?? null,
            },
            idempotency: {
              sourceType: 'agent_work_queue',
              sourceRef: row.id,
              contentHash: sha256(`agent.run.completed|${row.id}|${row.attempts + 1}`),
            },
          });
          if (callbackUrl && emittedCompleted.isNew && emittedCompleted.inserted) {
            await deliverRunCallback(callbackUrl, {
              id: emittedCompleted.inserted.id,
              type: 'agent.run.completed',
              sourceAgent: row.agentId,
              correlationId: row.correlationId ?? null,
              workItemId: row.id,
              emittedAt: emittedCompleted.inserted.emittedAt.toISOString(),
              result: result.result ?? null,
            });
          }
        } else {
          await db
            .update(agentWorkQueue)
            .set({
              status: 'failed',
              completedAt,
              lastError: (result.errorMessage ?? 'unknown').slice(0, 2000),
              updatedAt: completedAt,
            })
            .where(eq(agentWorkQueue.id, row.id));
          summary.failed++;
          const emittedFailed = await emitEvent({
            type: 'agent.run.failed',
            sourceAgent: row.agentId,
            priority: 'high',
            payload: {
              workItemId: row.id,
              correlationId: row.correlationId ?? null,
              error: result.errorMessage ?? 'unknown',
            },
            idempotency: {
              sourceType: 'agent_work_queue',
              sourceRef: row.id,
              contentHash: sha256(`agent.run.failed|${row.id}|${row.attempts + 1}`),
            },
          });
          if (callbackUrl && emittedFailed.isNew && emittedFailed.inserted) {
            await deliverRunCallback(callbackUrl, {
              id: emittedFailed.inserted.id,
              type: 'agent.run.failed',
              sourceAgent: row.agentId,
              correlationId: row.correlationId ?? null,
              workItemId: row.id,
              emittedAt: emittedFailed.inserted.emittedAt.toISOString(),
              error: result.errorMessage ?? 'unknown',
            });
          }
        }
      } catch (err: any) {
        const completedAt = new Date();
        await db
          .update(agentWorkQueue)
          .set({
            status: 'failed',
            completedAt,
            lastError: String(err?.message ?? err).slice(0, 2000),
            updatedAt: completedAt,
          })
          .where(eq(agentWorkQueue.id, row.id));
        summary.failed++;
        const emittedException = await emitEvent({
          type: 'agent.run.failed',
          sourceAgent: row.agentId,
          priority: 'high',
          payload: {
            workItemId: row.id,
            correlationId: row.correlationId ?? null,
            error: String(err?.message ?? err),
          },
          idempotency: {
            sourceType: 'agent_work_queue',
            sourceRef: row.id,
            contentHash: sha256(`agent.run.failed|${row.id}|${row.attempts + 1}|exception`),
          },
        });
        if (callbackUrl && emittedException.isNew && emittedException.inserted) {
          await deliverRunCallback(callbackUrl, {
            id: emittedException.inserted.id,
            type: 'agent.run.failed',
            sourceAgent: row.agentId,
            correlationId: row.correlationId ?? null,
            workItemId: row.id,
            emittedAt: emittedException.inserted.emittedAt.toISOString(),
            error: String(err?.message ?? err),
          });
        }
      }
    } finally {
      await db.execute(sql`SELECT pg_advisory_unlock(${lockKey})`);
    }
  }

  return summary;
}

async function runPromiseSweep(limit = 500): Promise<void> {
  const rows = await db
    .select({
      id: agentPromises.id,
      status: agentPromises.status,
      dueAt: agentPromises.dueAt,
      warningWindowSec: agentPromises.warningWindowSec,
    })
    .from(agentPromises)
    .where(sql`${agentPromises.status} IN ('open','at_risk')`)
    .limit(limit);

  const decisions = detectBreaches(rows as any);
  for (const d of decisions) {
    if (d.action === 'mark_breached') {
      await markBreached(d.promiseId);
    } else {
      await markAtRisk(d.promiseId, 'within warning window');
    }
  }
}

/**
 * Postgres advisory lock takes a 64-bit int; hash the agentId into a
 * stable 31-bit value (positive int4) so it fits and is reproducible.
 */
function agentLockKey(agentId: string): number {
  const h = createHash('sha256').update(agentId.toUpperCase()).digest();
  // Use first 4 bytes as unsigned, then mask to 31 bits to stay positive.
  const n = h.readUInt32BE(0) & 0x7fffffff;
  return n;
}

export const __internal = { agentLockKey, runPromiseSweep };
