/**
 * Integration tests for Playwright hard-timeout recovery + dead-instance lock sweep.
 *
 * Covers:
 *  1. Scheduler hard-timeout against a "hung Chromium" (a real spawned `sleep`
 *     child registered in playwright-process-registry) — asserts the PID is
 *     SIGKILLed by the scheduler's timeout branch, the distributed lock is
 *     released, and the task is re-queued with exponential backoff (status
 *     pending, retryCount=1, nextRetryAt ≈ now+5min, recordPlaywrightFailure
 *     called).
 *  2. sweepDeadInstanceLocks — when a lock row's server_pid points to a
 *     process that no longer exists, the row is deleted.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { spawn, type ChildProcess } from 'child_process';
import {
  registerPlaywrightProcess,
  listRegisteredPlaywrightPids,
} from '../../artifacts/api-server/src/services/playwright-process-registry';
import type { AgentTask } from '@shared/schema';

type AgentIdempotencyModule = typeof import('../../artifacts/api-server/src/services/agent-idempotency');

// ─── Mocks ────────────────────────────────────────────────────────────────
// Mock heavy modules so importing agent-scheduler.ts does not pull in a real
// DB / Express / Playwright runtime. We keep agent-idempotency mostly real so
// the sweepDeadInstanceLocks integration test exercises the actual SQL flow
// against a mocked pool.

const { poolQueryMock, recordPlaywrightFailureMock } = vi.hoisted(() => ({
  poolQueryMock: vi.fn(),
  recordPlaywrightFailureMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    select: vi.fn().mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) }),
    insert: vi.fn().mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined), returning: vi.fn().mockResolvedValue([]) }) }),
    update: vi.fn().mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) }) }),
    delete: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue({ rowCount: 0 }) }),
  },
  pool: { query: poolQueryMock },
  instrumentedQuery: vi.fn(),
}));

vi.mock('../../artifacts/api-server/src/index', () => ({
  log: vi.fn(),
}));

vi.mock('../../artifacts/api-server/src/storage', () => ({
  storage: {
    getAllAgentTasks: vi.fn().mockResolvedValue([]),
    updateAgentTask: vi.fn().mockResolvedValue(undefined),
    createAgentTask: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../artifacts/api-server/src/services/agent-executor', () => ({
  executeAgentTask: vi.fn(),
  getAgentTaskStatus: vi.fn(),
}));

vi.mock('../../artifacts/api-server/src/services/sentinel', () => ({
  sentinel: { notify: vi.fn().mockResolvedValue(undefined) },
  AGENT_DIVISIONS: {},
}));

vi.mock('../../artifacts/api-server/src/services/marketing-orchestrator', () => ({
  marketingOrchestrator: { runDailyProductEnhancement: vi.fn() },
}));

vi.mock('../../artifacts/api-server/src/services/auto-implementer', () => ({
  autoImplementer: {
    checkGoogleOAuthSecrets: () => ({ valid: false, missing: [] }),
    runRetroactiveProcessing: vi.fn(),
  },
}));

vi.mock('../../artifacts/api-server/src/services/agent-locks', () => ({
  lockManager: {
    acquireLocksAsync: vi.fn().mockResolvedValue(true),
    releaseLocksAsync: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../artifacts/api-server/src/services/webhook-dispatcher', () => ({
  dispatchWebhook: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../artifacts/api-server/src/services/playwright-circuit-breaker', () => ({
  PLAYWRIGHT_CANONICAL: { RUPA: 'RUPA_HEALTH_AGENT', PRESENTATION_PDF: 'PRESENTATION_PDF' },
  resolvePlaywrightAgentKey: (agentId: string | null | undefined): string | null => {
    const id = (agentId || '').toUpperCase();
    if (id === 'RUPA' || id === 'RUPA_HEALTH_AGENT') return 'RUPA_HEALTH_AGENT';
    if (id === 'PRESENTATION_PDF') return 'PRESENTATION_PDF';
    return null;
  },
  checkPlaywrightCircuit: vi.fn().mockResolvedValue({ open: false }),
  recordPlaywrightFailure: recordPlaywrightFailureMock,
}));

// agent-idempotency: keep sweepDeadInstanceLocks REAL so the second describe
// block exercises the actual implementation against the mocked pool. Stub the
// few exports the scheduler hot-path uses.
vi.mock('../../artifacts/api-server/src/services/agent-idempotency', async () => {
  const actual = await vi.importActual<AgentIdempotencyModule>(
    '../../artifacts/api-server/src/services/agent-idempotency',
  );
  return {
    ...actual,
    isAgentPaused: vi.fn().mockResolvedValue(false),
    runIdempotencyMaintenance: vi.fn().mockResolvedValue(undefined),
    acquireIdempotencySlot: vi.fn().mockResolvedValue({ reserved: true }),
    updateIdempotencyTaskId: vi.fn().mockResolvedValue(undefined),
  } satisfies AgentIdempotencyModule;
});

// ─── Imports under test (after mocks) ─────────────────────────────────────
import { storage } from '../../artifacts/api-server/src/storage';
import { lockManager } from '../../artifacts/api-server/src/services/agent-locks';
import { executeAgentTask } from '../../artifacts/api-server/src/services/agent-executor';
import { checkAndExecuteTasks } from '../../artifacts/api-server/src/services/agent-scheduler';
import { sweepDeadInstanceLocks, SERVER_INSTANCE_ID, SERVER_PID } from '../../artifacts/api-server/src/services/agent-idempotency';

// Typed accessors for the mocks. vi.mocked() preserves the signature of the
// underlying export so test code stays type-safe.
const mockedGetAllAgentTasks = vi.mocked(storage.getAllAgentTasks);
const mockedUpdateAgentTask = vi.mocked(storage.updateAgentTask);
const mockedExecuteAgentTask = vi.mocked(executeAgentTask);
const mockedAcquireLocks = vi.mocked(lockManager.acquireLocksAsync);
const mockedReleaseLocks = vi.mocked(lockManager.releaseLocksAsync);

/** Build an AgentTask fixture without leaking `any` into call sites. */
function makeTask(overrides: Partial<AgentTask> & Pick<AgentTask, 'id' | 'agentId'>): AgentTask {
  const now = new Date();
  return {
    id: overrides.id,
    agentId: overrides.agentId,
    title: 'Generate Canva design',
    description: 'hung renderer simulation',
    status: 'pending',
    progress: 0,
    priority: 1,
    retryCount: 0,
    nextRetryAt: null,
    createdAt: now,
    updatedAt: now,
    division: 'marketing',
    ...overrides,
  } as AgentTask;
}

// Pick a PID guaranteed not to exist on this host. PID_MAX_LIMIT on Linux is
// configurable but defaults to 32768/4194304; on macOS the practical max is
// 99999. 2_147_483_646 (INT32_MAX-1) is reliably absent and rejected by
// process.kill with ESRCH on every platform we run on.
const NON_EXISTENT_PID = 2_147_483_646;

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000, stepMs = 25): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await new Promise(r => setTimeout(r, stepMs));
  }
}

/** Find the first storage.updateAgentTask call whose update payload satisfies a predicate. */
function findUpdateCall(
  predicate: (updates: Partial<AgentTask>) => boolean,
): { id: string; updates: Partial<AgentTask> } | undefined {
  for (const call of mockedUpdateAgentTask.mock.calls) {
    const [id, updates] = call as [string, Partial<AgentTask>];
    if (predicate(updates)) return { id, updates };
  }
  return undefined;
}

describe('Playwright timeout + lock recovery (E2E)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    poolQueryMock.mockReset();
    mockedAcquireLocks.mockResolvedValue(true);
    mockedReleaseLocks.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('SIGKILLs a hung Chromium PID, releases the distributed lock, and re-queues with exponential backoff', async () => {
    // Spawn a real OS-level child process to stand in for a stuck Chromium.
    // `sleep 60` gives us 60s of runway — far more than the test needs and
    // still bounded so a leaked test cannot zombify the worker.
    const child: ChildProcess = spawn('sleep', ['60'], { stdio: 'ignore', detached: false });
    expect(child.pid).toBeGreaterThan(0);
    const stuckPid = child.pid as number;
    // Avoid an unhandled 'error' event terminating the test runner if the
    // child gets SIGKILLed under us (which is exactly what we're testing).
    child.on('error', () => {});

    const taskId = 'task-hung-canva-' + stuckPid;

    // Register the PID against the task — exactly as the real Playwright
    // launch path does in production.
    registerPlaywrightProcess(taskId, stuckPid);
    expect(listRegisteredPlaywrightPids().some(t => t.taskId === taskId)).toBe(true);

    // Storage returns one eligible Playwright-driven task.
    mockedGetAllAgentTasks.mockResolvedValue([makeTask({ id: taskId, agentId: 'RUPA' })]);

    // executeAgentTask hangs forever — only the scheduler's race-timer can
    // resolve the Promise.race.
    mockedExecuteAgentTask.mockImplementation(() => new Promise(() => {}));

    // Use fake timers so we can fast-forward through the 30-min hard timeout.
    vi.useFakeTimers();

    // Kick off the scheduler dispatch. checkAndExecuteTasks returns AFTER
    // dispatching, so we await it just to advance through dispatch logic.
    await checkAndExecuteTasks();

    // Acquire-side assertion: the agent lock was acquired.
    expect(mockedAcquireLocks).toHaveBeenCalledWith(
      ['agent-canva'],
      `scheduler-${taskId}`,
      expect.any(Number),
    );

    // Advance past the 30-min TASK_EXECUTION_TIMEOUT_MS so the timeout
    // setTimeout fires. advanceTimersByTimeAsync flushes microtasks too,
    // but the timeout callback chains several awaits (dynamic imports +
    // storage.updateAgentTask + lock release) so we step through deliberately.
    await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
    // Drain any remaining timers/microtasks queued by the .then chain.
    await vi.runAllTimersAsync();
    // Capture Date.now() in fake-timer space — the scheduler computed
    // nextRetryAt against this clock, so the backoff assertion must too.
    const fakeNowAtTimeout = Date.now();
    vi.useRealTimers();
    await waitFor(() => mockedUpdateAgentTask.mock.calls.length > 0);
    await waitFor(() => mockedReleaseLocks.mock.calls.length > 0);

    // 1. The hung PID should have been SIGKILLed.
    expect(isPidAlive(stuckPid)).toBe(false);
    // And removed from the registry as a side-effect of the kill.
    expect(listRegisteredPlaywrightPids().some(t => t.taskId === taskId)).toBe(false);

    // 2. The distributed lock should have been released.
    expect(mockedReleaseLocks).toHaveBeenCalledWith(['agent-canva'], `scheduler-${taskId}`);

    // 3. The task should have been re-queued with exponential backoff:
    //    status=pending, retryCount=1, nextRetryAt set ≈ +5 minutes from
    //    the time the timeout fired (5 * 60 * 1000 * 2^(1-1) = 5min).
    const requeue = findUpdateCall(u => u.status === 'pending');
    expect(requeue, 'expected a re-queue update call').toBeTruthy();
    if (!requeue) return; // appease the type narrower
    expect(requeue.id).toBe(taskId);
    expect(requeue.updates.status).toBe('pending');
    expect(requeue.updates.retryCount).toBe(1);
    expect(requeue.updates.nextRetryAt).toBeInstanceOf(Date);
    const nextRetryAt = requeue.updates.nextRetryAt as Date;
    const backoffMs = nextRetryAt.getTime() - fakeNowAtTimeout;
    // We advanced 31 min past dispatch; the timeout fired at +30 min and the
    // re-queue computed nextRetryAt = fired-time + 5 min, so relative to
    // fakeNowAtTimeout (+31 min) the gap is ≈ 4 min. Allow a wide window
    // to absorb any extra fake-time drift from microtask flushes.
    expect(backoffMs).toBeGreaterThan(3 * 60 * 1000);
    expect(backoffMs).toBeLessThan(7 * 60 * 1000);
    expect(typeof requeue.updates.errorLog).toBe('string');
    expect(requeue.updates.errorLog).toMatch(/timed out|next retry/i);

    // 4. recordPlaywrightFailure should have been invoked so the unified
    //    Playwright circuit breaker also sees the timeout (not just the
    //    per-agent breaker).
    expect(recordPlaywrightFailureMock).toHaveBeenCalledWith('RUPA_HEALTH_AGENT', expect.any(String));

    // Cleanup: ensure no zombie even if the test failed earlier.
    try { child.kill('SIGKILL'); } catch {}
  }, 30000);

  it('exponential backoff doubles on each retry (5m → 10m → 20m → 40m → 60m cap)', async () => {
    // Spread across retry counts to assert the formula matches
    // Math.min(5*60*1000 * 2^(retry-1), 60*60*1000).
    const expectedBackoffsMin = [5, 10, 20, 40, 60, 60];
    // Loop one past the ladder (retry 7) to assert terminal failure once
    // retryCount exceeds MAX_PW_RETRIES.
    const lastRetry = expectedBackoffsMin.length + 1;

    for (let retry = 1; retry <= lastRetry; retry++) {
      const taskId = `task-canva-retry-${retry}`;
      mockedGetAllAgentTasks.mockResolvedValue([
        makeTask({ id: taskId, agentId: 'RUPA', retryCount: retry - 1, description: '' }),
      ]);
      mockedUpdateAgentTask.mockClear();
      mockedExecuteAgentTask.mockResolvedValueOnce({ success: false, error: 'browser launch failed' });

      await checkAndExecuteTasks();
      await waitFor(() => mockedUpdateAgentTask.mock.calls.length > 0);

      const requeue = findUpdateCall(u => u.status === 'pending' || u.status === 'failed');
      expect(requeue, `retry #${retry} should produce an update`).toBeTruthy();
      if (!requeue) continue;
      if (retry > 6) {
        expect(requeue.updates.status).toBe('failed');
      } else {
        expect(requeue.updates.status).toBe('pending');
        expect(requeue.updates.retryCount).toBe(retry);
        const nextRetryAt = requeue.updates.nextRetryAt as Date;
        const ms = nextRetryAt.getTime() - Date.now();
        const expectedMs = expectedBackoffsMin[retry - 1] * 60 * 1000;
        // Allow up to 2s scheduling slack.
        expect(ms).toBeGreaterThan(expectedMs - 2000);
        expect(ms).toBeLessThan(expectedMs + 2000);
      }
    }
  }, 15000);
});

describe('sweepDeadInstanceLocks — non-existent PID', () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
  });

  it('deletes lock rows whose server_pid points to a non-existent process', async () => {
    // Order of queries inside sweepDeadInstanceLocks:
    //   (a) DELETE pid-reuse collisions       → rowCount 0 (no collisions)
    //   (b) DELETE heartbeat-stale rows       → rowCount 0
    //   (c) SELECT candidates with stale-but- → 1 row with NON_EXISTENT_PID
    //       not-yet-90s heartbeats
    //   (d) DELETE for that specific row      → rowCount 1
    poolQueryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // (a)
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // (b)
      .mockResolvedValueOnce({                          // (c)
        rowCount: 1,
        rows: [{ resource_id: 'agent-canva', server_pid: NON_EXISTENT_PID }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] }); // (d)

    const swept = await sweepDeadInstanceLocks();

    expect(swept).toBe(1);
    expect(poolQueryMock).toHaveBeenCalledTimes(4);

    // (a) PID-reuse delete uses our SERVER_PID + a "different instance UUID"
    //     check.
    const [aSql, aParams] = poolQueryMock.mock.calls[0] as [string, unknown[]];
    expect(aSql).toMatch(/DELETE FROM agent_distributed_locks/);
    expect(aSql).toMatch(/server_pid\s*=\s*\$1/);
    expect(aParams).toEqual([SERVER_PID, SERVER_INSTANCE_ID]);

    // (b) Heartbeat staleness delete.
    const [bSql] = poolQueryMock.mock.calls[1] as [string, unknown[]];
    expect(bSql).toMatch(/heartbeat_at\s*<\s*now\(\)\s*-\s*interval\s*'90 seconds'/);

    // (c) Candidates SELECT.
    const [cSql] = poolQueryMock.mock.calls[2] as [string, unknown[]];
    expect(cSql).toMatch(/SELECT\s+resource_id,\s*server_pid/);
    expect(cSql).toMatch(/server_pid IS NOT NULL/);

    // (d) Targeted delete for the dead PID.
    const [dSql, dParams] = poolQueryMock.mock.calls[3] as [string, unknown[]];
    expect(dSql).toMatch(/DELETE FROM agent_distributed_locks WHERE resource_id = \$1 AND server_pid = \$2/);
    expect(dParams).toEqual(['agent-canva', NON_EXISTENT_PID]);
  });

  it('keeps lock rows whose server_pid is alive (this process)', async () => {
    poolQueryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({
        rowCount: 1,
        // Use this very test process's PID — it is, by definition, alive.
        rows: [{ resource_id: 'agent-pixel', server_pid: process.pid }],
      });
    // No fourth DELETE expected since process.kill(pid, 0) succeeds.

    const swept = await sweepDeadInstanceLocks();
    expect(swept).toBe(0);
    expect(poolQueryMock).toHaveBeenCalledTimes(3);
  });
});
