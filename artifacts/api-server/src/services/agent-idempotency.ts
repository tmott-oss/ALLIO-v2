import { db, pool } from '../db';
import { agentIdempotency, agentDistributedLocks, agentCircuitBreaker } from '@shared/schema';
import { eq, lt, and, ne, sql as dsql } from 'drizzle-orm';
import { log } from '../index';
import crypto from 'crypto';

const FINGERPRINT_TTL_MS = 24 * 60 * 60 * 1000;
const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_PAUSE_MINUTES = 60;

// Unique identifier for this server process. On startup, we sweep any locks
// left over from previous instances (PID may collide cross-restart, but
// instance UUIDs do not).
export const SERVER_INSTANCE_ID = crypto.randomUUID();
export const SERVER_PID = process.pid;

export function buildFingerprint(agentId: string, actionType: string, targetEntity: string): string {
  const raw = `${agentId.toLowerCase()}:${actionType.toLowerCase()}:${targetEntity.toLowerCase()}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export async function checkIdempotency(
  agentId: string,
  actionType: string,
  targetEntity: string
): Promise<{ isDuplicate: boolean; existingTaskId?: string }> {
  try {
    const fingerprint = buildFingerprint(agentId, actionType, targetEntity);
    const now = new Date();

    const existing = await db
      .select()
      .from(agentIdempotency)
      .where(eq(agentIdempotency.fingerprint, fingerprint))
      .limit(1);

    if (existing.length > 0 && existing[0].expiresAt > now) {
      return { isDuplicate: true, existingTaskId: existing[0].taskId ?? undefined };
    }

    return { isDuplicate: false };
  } catch (error: any) {
    log(`[IDEMPOTENCY] Check error: ${error.message}`, 'agent-idempotency');
    return { isDuplicate: false };
  }
}

/**
 * Atomically reserves an idempotency slot for the given fingerprint.
 * Returns { reserved: true } if this caller is the first to claim the slot (task should be created).
 * Returns { reserved: false, existingTaskId } if a live fingerprint already exists (skip creation).
 *
 * Uses a raw INSERT that fails on conflict with a non-expired row, so concurrent callers
 * racing to claim the same fingerprint can only produce one winner.
 * Callers must update the taskId with updateIdempotencyTaskId once the task is created.
 */
export async function acquireIdempotencySlot(
  agentId: string,
  actionType: string,
  targetEntity: string,
  ttlMs: number = FINGERPRINT_TTL_MS
): Promise<{ reserved: boolean; existingTaskId?: string }> {
  try {
    const fingerprint = buildFingerprint(agentId, actionType, targetEntity);
    const expiresAt = new Date(Date.now() + ttlMs);
    const now = new Date();

    // Atomically insert or check: delete expired entry and insert in one round-trip by using
    // INSERT ... ON CONFLICT DO UPDATE SET ... WHERE (condition that only applies when expired).
    // When the existing fingerprint is still live, the WHERE clause prevents the update,
    // so rowCount = 0 (conflict happened but no row was updated) → duplicate detected.
    const result = await pool.query<{ agent_id: string; task_id: string | null }>(
      `INSERT INTO agent_idempotency (fingerprint, agent_id, action_type, target_entity, expires_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (fingerprint) DO UPDATE
         SET agent_id = EXCLUDED.agent_id,
             action_type = EXCLUDED.action_type,
             target_entity = EXCLUDED.target_entity,
             expires_at = EXCLUDED.expires_at,
             task_id = NULL
         WHERE agent_idempotency.expires_at < $6
       RETURNING agent_id, task_id`,
      [fingerprint, agentId, actionType, targetEntity, expiresAt, now]
    );

    if (result.rowCount !== null && result.rowCount > 0) {
      return { reserved: true };
    }

    // Row existed and was not updated (still live) — fetch existing taskId for logging
    const existing = await db
      .select({ taskId: agentIdempotency.taskId })
      .from(agentIdempotency)
      .where(eq(agentIdempotency.fingerprint, fingerprint))
      .limit(1);

    return { reserved: false, existingTaskId: existing[0]?.taskId ?? undefined };
  } catch (error: any) {
    log(`[IDEMPOTENCY] acquireIdempotencySlot error: ${error.message}`, 'agent-idempotency');
    // On error, allow task creation to proceed (fail-open) rather than blocking the system
    return { reserved: true };
  }
}

/**
 * Updates the taskId on an idempotency record after the task has been created.
 * Call this after a successful acquireIdempotencySlot + task creation.
 */
export async function updateIdempotencyTaskId(
  agentId: string,
  actionType: string,
  targetEntity: string,
  taskId: string
): Promise<void> {
  try {
    const fingerprint = buildFingerprint(agentId, actionType, targetEntity);
    await db
      .update(agentIdempotency)
      .set({ taskId })
      .where(eq(agentIdempotency.fingerprint, fingerprint));
  } catch (error: any) {
    log(`[IDEMPOTENCY] updateIdempotencyTaskId error: ${error.message}`, 'agent-idempotency');
  }
}

export async function recordIdempotency(
  agentId: string,
  actionType: string,
  targetEntity: string,
  taskId?: string,
  ttlMs: number = FINGERPRINT_TTL_MS
): Promise<void> {
  try {
    const fingerprint = buildFingerprint(agentId, actionType, targetEntity);
    const expiresAt = new Date(Date.now() + ttlMs);

    await db
      .insert(agentIdempotency)
      .values({
        fingerprint,
        agentId,
        actionType,
        targetEntity,
        taskId,
        expiresAt,
      })
      .onConflictDoUpdate({
        target: agentIdempotency.fingerprint,
        set: {
          taskId,
          expiresAt,
        },
      });
  } catch (error: any) {
    log(`[IDEMPOTENCY] Record error: ${error.message}`, 'agent-idempotency');
  }
}

export async function cleanExpiredIdempotencyKeys(): Promise<number> {
  try {
    const result = await db
      .delete(agentIdempotency)
      .where(lt(agentIdempotency.expiresAt, new Date()));
    return (result as unknown as { rowCount: number }).rowCount ?? 0;
  } catch (error: any) {
    log(`[IDEMPOTENCY] Cleanup error: ${error.message}`, 'agent-idempotency');
    return 0;
  }
}

/**
 * Atomically acquires a distributed lock using PostgreSQL's INSERT ... ON CONFLICT DO NOTHING
 * combined with a conditional UPDATE. The single SQL statement ensures no TOCTOU race:
 *
 *   INSERT INTO agent_distributed_locks (resource_id, owner_id, expires_at)
 *   VALUES ($1, $2, $3)
 *   ON CONFLICT (resource_id) DO UPDATE
 *     SET owner_id = $2, expires_at = $3, acquired_at = now()
 *     WHERE agent_distributed_locks.expires_at < now()           -- expired lock
 *        OR agent_distributed_locks.owner_id = $2               -- re-entrant same owner
 *   RETURNING owner_id
 *
 * If the RETURNING row has owner_id = ownerId, the lock was acquired.
 * If the row is absent from RETURNING, a live lock held by a different owner blocked us.
 */
export async function acquireDistributedLockIfFree(
  resourceId: string,
  ownerId: string,
  timeoutMs: number = 10 * 60 * 1000
): Promise<boolean> {
  try {
    const expiresAt = new Date(Date.now() + timeoutMs);

    const result = await pool.query<{ owner_id: string }>(
      `INSERT INTO agent_distributed_locks (resource_id, owner_id, expires_at, acquired_at, server_instance_id, server_pid, heartbeat_at)
       VALUES ($1, $2, $3, now(), $4, $5, now())
       ON CONFLICT (resource_id) DO UPDATE
         SET owner_id = $2, expires_at = $3, acquired_at = now(),
             server_instance_id = $4, server_pid = $5, heartbeat_at = now()
         WHERE agent_distributed_locks.expires_at < now()
            OR agent_distributed_locks.owner_id = $2
       RETURNING owner_id`,
      [resourceId, ownerId, expiresAt, SERVER_INSTANCE_ID, SERVER_PID]
    );

    const acquired = result.rowCount !== null && result.rowCount > 0 && result.rows[0].owner_id === ownerId;
    if (acquired) {
      log(`[DLOCK] ${ownerId} acquired lock on ${resourceId}`, 'agent-idempotency');
    } else {
      log(`[DLOCK] ${ownerId} failed to acquire ${resourceId} — held by another owner`, 'agent-idempotency');
    }
    return acquired;
  } catch (error: any) {
    log(`[DLOCK] acquireDistributedLockIfFree error: ${error.message}`, 'agent-idempotency');
    return false;
  }
}

export async function releaseDistributedLock(
  resourceId: string,
  ownerId: string
): Promise<void> {
  try {
    await db
      .delete(agentDistributedLocks)
      .where(
        and(
          eq(agentDistributedLocks.resourceId, resourceId),
          eq(agentDistributedLocks.ownerId, ownerId)
        )
      );
    log(`[DLOCK] ${ownerId} released lock on ${resourceId}`, 'agent-idempotency');
  } catch (error: any) {
    log(`[DLOCK] releaseDistributedLock error: ${error.message}`, 'agent-idempotency');
  }
}

export async function cleanExpiredDistributedLocks(): Promise<number> {
  try {
    const result = await db
      .delete(agentDistributedLocks)
      .where(lt(agentDistributedLocks.expiresAt, new Date()));
    return (result as unknown as { rowCount: number }).rowCount ?? 0;
  } catch (error: any) {
    log(`[DLOCK] Cleanup error: ${error.message}`, 'agent-idempotency');
    return 0;
  }
}

/**
 * Releases all locks owned by the current server instance. Call on graceful
 * shutdown so that a SIGTERM/SIGINT does not strand locks for 5–10 minutes.
 */
export async function releaseAllLocksForThisInstance(): Promise<number> {
  try {
    const result = await pool.query(
      `DELETE FROM agent_distributed_locks WHERE server_instance_id = $1`,
      [SERVER_INSTANCE_ID]
    );
    return result.rowCount ?? 0;
  } catch (error: any) {
    log(`[DLOCK] releaseAllLocksForThisInstance error: ${error.message}`, 'agent-idempotency');
    return 0;
  }
}

/**
 * Sweeps locks belonging to dead server instances. Three cases handled:
 *  (a) PID-reuse collision: same PID but a different instance UUID (we are
 *      definitely the new occupant of that PID).
 *  (b) Heartbeat staleness: heartbeat_at older than 90s while the lock
 *      claims to still be held — owner instance is wedged or gone (heartbeat
 *      runs every 20s, so 90s = ~4 missed beats).
 *  (c) Local-PID liveness: lock claims it lives on THIS host's PID space and
 *      that PID is no longer alive (process.kill(pid, 0) throws ESRCH).
 *      We can only check this for locks whose server_pid corresponds to a
 *      process we can signal — i.e. locks acquired on this host. To stay
 *      safe across multi-host deployments we only attempt this for locks
 *      whose heartbeat is at least 60s stale.
 */
export async function sweepDeadInstanceLocks(): Promise<number> {
  let total = 0;
  try {
    // (a) PID-reuse collision
    const pidReuse = await pool.query(
      `DELETE FROM agent_distributed_locks
        WHERE server_pid = $1 AND server_instance_id IS DISTINCT FROM $2`,
      [SERVER_PID, SERVER_INSTANCE_ID]
    );
    total += pidReuse.rowCount ?? 0;

    // (b) Heartbeat staleness — owner wedged / killed and never released
    const stale = await pool.query(
      `DELETE FROM agent_distributed_locks
        WHERE heartbeat_at IS NOT NULL
          AND heartbeat_at < now() - interval '90 seconds'
          AND server_instance_id IS DISTINCT FROM $1`,
      [SERVER_INSTANCE_ID]
    );
    total += stale.rowCount ?? 0;

    // (c) Local-PID liveness for somewhat-stale locks (>60s heartbeat) —
    //     verify the OS process is actually alive; signal 0 throws ESRCH if not.
    const candidates = await pool.query<{ resource_id: string; server_pid: number | null }>(
      `SELECT resource_id, server_pid
         FROM agent_distributed_locks
        WHERE server_pid IS NOT NULL
          AND heartbeat_at < now() - interval '60 seconds'
          AND server_instance_id IS DISTINCT FROM $1`,
      [SERVER_INSTANCE_ID]
    );
    for (const row of candidates.rows) {
      const pid = row.server_pid;
      if (!pid) continue;
      let alive = true;
      try { process.kill(pid, 0); } catch { alive = false; }
      if (!alive) {
        const r = await pool.query(
          `DELETE FROM agent_distributed_locks WHERE resource_id = $1 AND server_pid = $2`,
          [row.resource_id, pid]
        );
        total += r.rowCount ?? 0;
      }
    }

    if (total > 0) {
      log(`[DLOCK] Swept ${total} stale/dead-instance locks (pid-reuse + heartbeat staleness + dead-PID liveness)`, 'agent-idempotency');
    }
    return total;
  } catch (error: any) {
    log(`[DLOCK] sweepDeadInstanceLocks error: ${error.message}`, 'agent-idempotency');
    return total;
  }
}

/**
 * Heartbeat — bump heartbeat_at on all locks held by this server instance.
 * Allows other servers to detect liveness independent of TTL.
 */
export async function heartbeatThisInstanceLocks(): Promise<void> {
  try {
    await pool.query(
      `UPDATE agent_distributed_locks SET heartbeat_at = now() WHERE server_instance_id = $1`,
      [SERVER_INSTANCE_ID]
    );
  } catch {}
}

export async function recordAgentFailure(agentId: string): Promise<{
  consecutiveFailures: number;
  shouldPause: boolean;
}> {
  try {
    const existing = await db
      .select()
      .from(agentCircuitBreaker)
      .where(eq(agentCircuitBreaker.agentId, agentId))
      .limit(1);

    const currentFailures = existing.length > 0 ? existing[0].consecutiveFailures : 0;
    const newCount = currentFailures + 1;
    const shouldPause = newCount >= CIRCUIT_BREAKER_THRESHOLD;
    const now = new Date();

    const pausedUntil = shouldPause
      ? new Date(Date.now() + CIRCUIT_BREAKER_PAUSE_MINUTES * 60 * 1000)
      : null;

    await db
      .insert(agentCircuitBreaker)
      .values({
        agentId,
        consecutiveFailures: newCount,
        state: shouldPause ? 'open' : 'closed',
        lastFailureAt: now,
        pausedAt: shouldPause ? now : null,
        pausedUntil,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: agentCircuitBreaker.agentId,
        set: {
          consecutiveFailures: newCount,
          state: shouldPause ? 'open' : 'closed',
          lastFailureAt: now,
          pausedAt: shouldPause ? now : (existing[0]?.pausedAt ?? null),
          pausedUntil,
          updatedAt: now,
        },
      });

    if (shouldPause) {
      log(`[CIRCUIT-BREAKER] Agent ${agentId} has hit ${newCount} consecutive failures. Pausing for ${CIRCUIT_BREAKER_PAUSE_MINUTES} minutes.`, 'agent-idempotency');
    }

    return { consecutiveFailures: newCount, shouldPause };
  } catch (error: any) {
    log(`[CIRCUIT-BREAKER] recordAgentFailure error: ${error.message}`, 'agent-idempotency');
    return { consecutiveFailures: 0, shouldPause: false };
  }
}

export async function recordAgentSuccess(agentId: string): Promise<void> {
  try {
    const now = new Date();
    await db
      .insert(agentCircuitBreaker)
      .values({
        agentId,
        consecutiveFailures: 0,
        state: 'closed',
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: agentCircuitBreaker.agentId,
        set: {
          consecutiveFailures: 0,
          state: 'closed',
          pausedAt: null,
          pausedUntil: null,
          updatedAt: now,
        },
      });
    // Resolve any active circuit-breaker alert dedupe row so the next
    // genuine pause emits a fresh email instead of being suppressed.
    try {
      const { markAlertResolved } = await import('./sentinel-alert-dedupe');
      await markAlertResolved({
        alertType: 'circuit_breaker',
        entity: agentId.toUpperCase(),
        severity: 'high',
      });
    } catch {}
  } catch (error: any) {
    log(`[CIRCUIT-BREAKER] recordAgentSuccess error: ${error.message}`, 'agent-idempotency');
  }
}

export async function isAgentPaused(agentId: string): Promise<boolean> {
  try {
    const row = await db
      .select()
      .from(agentCircuitBreaker)
      .where(eq(agentCircuitBreaker.agentId, agentId))
      .limit(1);

    if (row.length === 0) return false;

    const breaker = row[0];
    if (breaker.state !== 'open') return false;

    if (breaker.pausedUntil && breaker.pausedUntil <= new Date()) {
      await db
        .update(agentCircuitBreaker)
        .set({ state: 'half-open', updatedAt: new Date() })
        .where(eq(agentCircuitBreaker.agentId, agentId));
      log(`[CIRCUIT-BREAKER] Agent ${agentId} circuit breaker moved to half-open (pause expired)`, 'agent-idempotency');
      return false;
    }

    return true;
  } catch (error: any) {
    log(`[CIRCUIT-BREAKER] isAgentPaused error: ${error.message}`, 'agent-idempotency');
    return false;
  }
}

export async function getCircuitBreakerStates(): Promise<Array<{ agentId: string; state: string; consecutiveFailures: number; pausedUntil: Date | null }>> {
  try {
    return await db.select().from(agentCircuitBreaker);
  } catch {
    return [];
  }
}

export async function runIdempotencyMaintenance(): Promise<void> {
  const expiredKeys = await cleanExpiredIdempotencyKeys();
  const expiredLocks = await cleanExpiredDistributedLocks();
  if (expiredKeys > 0 || expiredLocks > 0) {
    log(`[IDEMPOTENCY] Maintenance: removed ${expiredKeys} expired keys, ${expiredLocks} expired locks`, 'agent-idempotency');
  }
}
