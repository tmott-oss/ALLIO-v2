import { log } from '../index';
import {
  acquireDistributedLockIfFree,
  releaseDistributedLock,
  cleanExpiredDistributedLocks,
  releaseAllLocksForThisInstance,
  sweepDeadInstanceLocks,
  heartbeatThisInstanceLocks,
  SERVER_INSTANCE_ID,
} from './agent-idempotency';
import { db } from '../db';
import { agentDistributedLocks } from '@shared/schema';
import { eq } from 'drizzle-orm';

export interface Lock {
  resourceId: string;
  ownerId: string;
  expiresAt: number;
}

class AgentLockManager {
  private cleanupInterval: NodeJS.Timeout | null = null;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private shutdownHooked = false;

  constructor() {
    this.startCleanupInterval();
    this.startHeartbeat();
    this.installShutdownHandlers();
    // Sweep dead-instance locks once at boot. Don't await — fire and forget.
    // If we recover any rows, push a Trustee + SENTINEL alert so operators
    // know a previous instance crashed without releasing locks.
    sweepDeadInstanceLocks()
      .then(async (deleted) => {
        if (deleted > 0) {
          try {
            const { alertStaleLockSweep } = await import('./playwright-health-alerts');
            await alertStaleLockSweep(deleted);
          } catch (err: any) {
            log(`[LOCK] Failed to dispatch boot-sweep alert: ${err?.message ?? err}`, 'agent-locks');
          }
        }
      })
      .catch(() => {});
  }

  private startCleanupInterval() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
    this.cleanupInterval = setInterval(async () => {
      try {
        const cleaned = await cleanExpiredDistributedLocks();
        if (cleaned > 0) {
          log(`[LOCK] Cleaned up ${cleaned} stale DB locks`, 'agent-locks');
        }
        await sweepDeadInstanceLocks().catch(() => {});
      } catch (err: any) {
        log(`[LOCK] Cleanup error: ${err.message}`, 'agent-locks');
      }
    }, 30000);
  }

  private startHeartbeat() {
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    this.heartbeatInterval = setInterval(() => {
      heartbeatThisInstanceLocks().catch(() => {});
    }, 20000);
  }

  private installShutdownHandlers() {
    if (this.shutdownHooked) return;
    this.shutdownHooked = true;
    const release = async (signal: string) => {
      try {
        const n = await releaseAllLocksForThisInstance();
        if (n > 0) log(`[LOCK] ${signal}: released ${n} locks held by this instance (${SERVER_INSTANCE_ID})`, 'agent-locks');
      } catch {}
    };
    process.on('SIGTERM', () => { release('SIGTERM'); });
    process.on('SIGINT', () => { release('SIGINT'); });
    process.on('beforeExit', () => { release('beforeExit'); });
  }

  /**
   * Acquires distributed DB-backed locks atomically (all-or-nothing).
   * Returns true only if ALL requested locks were acquired.
   * Any caller that needs mutual exclusion must use this method.
   */
  public async acquireLocksAsync(resourceIds: string[], ownerId: string, timeoutMs: number = 5 * 60 * 1000): Promise<boolean> {
    const acquired: string[] = [];

    for (const resourceId of resourceIds) {
      const ok = await acquireDistributedLockIfFree(resourceId, ownerId, timeoutMs);
      if (!ok) {
        // All-or-nothing: release whatever we acquired before failing
        for (const rid of acquired) {
          await releaseDistributedLock(rid, ownerId);
        }
        return false;
      }
      acquired.push(resourceId);
    }

    return true;
  }

  /**
   * @deprecated Use acquireLocksAsync instead for true distributed locking.
   * This alias exists for callers migrating to async but must be awaited.
   */
  public acquireLocks(resourceIds: string[], ownerId: string, timeoutMs: number = 5 * 60 * 1000): Promise<boolean> {
    return this.acquireLocksAsync(resourceIds, ownerId, timeoutMs);
  }

  public async releaseLocksAsync(resourceIds: string[], ownerId: string): Promise<void> {
    await Promise.all(resourceIds.map(rid => releaseDistributedLock(rid, ownerId)));
  }

  public releaseLocks(resourceIds: string[], ownerId: string): void {
    for (const resourceId of resourceIds) {
      releaseDistributedLock(resourceId, ownerId).catch((err: any) => {
        log(`[LOCK] Release error for ${resourceId}: ${err.message}`, 'agent-locks');
      });
    }
  }

  public async getAllLocks(): Promise<Lock[]> {
    try {
      const rows = await db.select().from(agentDistributedLocks);
      return rows.map(r => ({
        resourceId: r.resourceId,
        ownerId: r.ownerId,
        expiresAt: r.expiresAt.getTime(),
      }));
    } catch {
      return [];
    }
  }

  public async forceReleaseLock(resourceId: string): Promise<boolean> {
    try {
      const rows = await db
        .select()
        .from(agentDistributedLocks)
        .where(eq(agentDistributedLocks.resourceId, resourceId))
        .limit(1);
      if (rows.length > 0) {
        await releaseDistributedLock(resourceId, rows[0].ownerId);
        log(`[LOCK] Force released DB lock on ${resourceId}`, 'agent-locks');
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

export const lockManager = new AgentLockManager();
