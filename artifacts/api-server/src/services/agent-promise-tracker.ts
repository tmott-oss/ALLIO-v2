/**
 * Phase 2 — agent promise tracker.
 *
 * First-class lifecycle for every commitment an agent makes to the
 * Trustee. Promises live in `agent_promises`; lifecycle transitions
 * emit corresponding events into `agent_event_log` so OPENCLAW can
 * surface them.
 *
 * Lifecycle:
 *
 *   open  ─►  at_risk  ─►  delivered
 *      \                  ▲
 *       └─►  breached     │
 *       └─►  cancelled    │
 *                         │
 *           (delivered terminal)
 *
 * The breach-detection function is intentionally pure so the
 * work-queue worker can call it on each tick without a setInterval
 * dedicated to promises.
 */
import { createHash } from 'crypto';
import { db } from '../db';
import { agentPromises, type AgentPromise as AgentPromiseRow } from '@shared/schema';
import { and, eq, lte, ne, sql } from 'drizzle-orm';
import { emitEvent } from './agent-event-emitter';

export interface CreatePromiseInput {
  agentId: string;
  summary: string;
  detail?: string | null;
  dueAt: Date;
  /** Seconds before `dueAt` at which to flip to `at_risk`. Default 4h. */
  warningWindowSec?: number;
  /** Optional explicit content hash; otherwise derived from summary + dueAt. */
  contentHash?: string;
}

function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function derivePromiseHash(agentId: string, summary: string, dueAt: Date): string {
  return sha256Hex(`${agentId.toUpperCase()}|${summary}|${dueAt.toISOString()}`);
}

export async function emitPromise(input: CreatePromiseInput): Promise<{
  promise: AgentPromiseRow;
  isNew: boolean;
}> {
  const agentId = input.agentId.toUpperCase();
  const contentHash =
    input.contentHash ?? derivePromiseHash(agentId, input.summary, input.dueAt);

  const inserted = await db
    .insert(agentPromises)
    .values({
      agentId,
      summary: input.summary,
      detail: input.detail ?? null,
      dueAt: input.dueAt,
      warningWindowSec: input.warningWindowSec ?? 4 * 60 * 60,
      status: 'open',
      contentHash,
    })
    .onConflictDoNothing({
      target: [agentPromises.agentId, agentPromises.contentHash],
    })
    .returning();

  let row = inserted[0];
  let isNew = !!row;
  if (!row) {
    const [existing] = await db
      .select()
      .from(agentPromises)
      .where(and(eq(agentPromises.agentId, agentId), eq(agentPromises.contentHash, contentHash)))
      .limit(1);
    if (!existing) throw new Error('emitPromise: insert returned nothing and no existing row');
    row = existing;
  }

  if (isNew) {
    await emitEvent({
      type: 'promise.created',
      sourceAgent: agentId,
      priority: 'normal',
      payload: {
        promiseId: row.id,
        summary: row.summary,
        dueAt: row.dueAt.toISOString(),
      },
      idempotency: {
        sourceType: 'agent_promise',
        sourceRef: row.id,
        contentHash: sha256Hex(`promise.created|${row.id}`),
      },
    });
  }

  return { promise: row, isNew };
}

export async function resolvePromise(
  promiseId: string,
  deliveryRef: string | null,
  deliveredByRunId?: string | null,
): Promise<AgentPromiseRow | null> {
  const now = new Date();
  const [updated] = await db
    .update(agentPromises)
    .set({
      status: 'delivered',
      deliveryRef,
      deliveredByRunId: deliveredByRunId ?? null,
      resolvedAt: now,
      updatedAt: now,
    })
    .where(and(eq(agentPromises.id, promiseId), ne(agentPromises.status, 'delivered')))
    .returning();

  if (!updated) return null;

  await emitEvent({
    type: 'promise.delivered',
    sourceAgent: updated.agentId,
    priority: 'normal',
    payload: {
      promiseId: updated.id,
      summary: updated.summary,
      deliveryRef: updated.deliveryRef,
      deliveredAt: now.toISOString(),
    },
    idempotency: {
      sourceType: 'agent_promise',
      sourceRef: updated.id,
      contentHash: sha256Hex(`promise.delivered|${updated.id}`),
    },
  });

  return updated;
}

export async function cancelPromise(promiseId: string, reason: string): Promise<AgentPromiseRow | null> {
  const now = new Date();
  const [updated] = await db
    .update(agentPromises)
    .set({ status: 'cancelled', resolvedAt: now, updatedAt: now })
    .where(and(eq(agentPromises.id, promiseId), ne(agentPromises.status, 'delivered')))
    .returning();
  if (!updated) return null;
  await emitEvent({
    type: 'promise.delivered', // structurally terminal; payload distinguishes cancel
    sourceAgent: updated.agentId,
    priority: 'low',
    payload: { promiseId: updated.id, cancelled: true, reason },
    idempotency: {
      sourceType: 'agent_promise',
      sourceRef: updated.id,
      contentHash: sha256Hex(`promise.cancelled|${updated.id}`),
    },
  });
  return updated;
}

export async function markAtRisk(promiseId: string, reason: string): Promise<AgentPromiseRow | null> {
  const now = new Date();
  const [updated] = await db
    .update(agentPromises)
    .set({ status: 'at_risk', updatedAt: now })
    .where(and(eq(agentPromises.id, promiseId), eq(agentPromises.status, 'open')))
    .returning();
  if (!updated) return null;
  await emitEvent({
    type: 'promise.at_risk',
    sourceAgent: updated.agentId,
    priority: 'high',
    payload: {
      promiseId: updated.id,
      summary: updated.summary,
      dueAt: updated.dueAt.toISOString(),
      reason,
    },
    idempotency: {
      sourceType: 'agent_promise',
      sourceRef: updated.id,
      contentHash: sha256Hex(`promise.at_risk|${updated.id}`),
    },
  });
  return updated;
}

export async function markBreached(promiseId: string): Promise<AgentPromiseRow | null> {
  const now = new Date();
  const [updated] = await db
    .update(agentPromises)
    .set({ status: 'breached', resolvedAt: now, updatedAt: now })
    .where(
      and(
        eq(agentPromises.id, promiseId),
        sql`${agentPromises.status} IN ('open','at_risk')`,
      ),
    )
    .returning();
  if (!updated) return null;
  await emitEvent({
    type: 'promise.breached',
    sourceAgent: updated.agentId,
    priority: 'urgent',
    payload: {
      promiseId: updated.id,
      summary: updated.summary,
      dueAt: updated.dueAt.toISOString(),
    },
    idempotency: {
      sourceType: 'agent_promise',
      sourceRef: updated.id,
      contentHash: sha256Hex(`promise.breached|${updated.id}`),
    },
  });
  return updated;
}

/**
 * Pure: classify a snapshot of promises into the transitions that the
 * caller (work-queue worker) should drive. Callers then issue
 * `markAtRisk` / `markBreached` for each entry. Pure shape makes this
 * trivially unit-testable; no `setInterval` lives inside the tracker.
 */
export interface BreachDecision {
  promiseId: string;
  action: 'mark_at_risk' | 'mark_breached';
}

export function detectBreaches(
  rows: Pick<AgentPromiseRow, 'id' | 'status' | 'dueAt' | 'warningWindowSec'>[],
  now: Date = new Date(),
): BreachDecision[] {
  const out: BreachDecision[] = [];
  for (const row of rows) {
    if (row.status !== 'open' && row.status !== 'at_risk') continue;
    const due = new Date(row.dueAt).getTime();
    const ms = now.getTime();
    if (ms >= due) {
      out.push({ promiseId: row.id, action: 'mark_breached' });
      continue;
    }
    if (row.status === 'open') {
      const warningStart = due - row.warningWindowSec * 1000;
      if (ms >= warningStart) {
        out.push({ promiseId: row.id, action: 'mark_at_risk' });
      }
    }
  }
  return out;
}

export const __internal = { derivePromiseHash, sha256Hex };
