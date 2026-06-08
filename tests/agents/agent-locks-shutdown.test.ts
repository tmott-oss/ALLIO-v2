/**
 * Tests for graceful-shutdown lock cleanup in agent-locks.ts.
 *
 * Covers the symmetric counterpart to sweepDeadInstanceLocks: when *this*
 * server instance receives SIGTERM/SIGINT/beforeExit, the AgentLockManager
 * shutdown handler must call releaseAllLocksForThisInstance(), which deletes
 * every row tagged with our SERVER_INSTANCE_ID. Without coverage, a
 * regression here silently doubles the time-to-recovery on every deploy
 * because stranded locks would only be reclaimed by the 5–10 minute
 * heartbeat-staleness sweep on the next instance.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { poolQueryMock } = vi.hoisted(() => ({
  poolQueryMock: vi.fn(),
}));

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
  },
  pool: { query: poolQueryMock },
  instrumentedQuery: vi.fn(),
}));

vi.mock('../../artifacts/api-server/src/index', () => ({
  log: vi.fn(),
}));

// Don't actually try to dispatch a Trustee/SENTINEL alert if the boot sweep
// reports a recovered row.
vi.mock('../../artifacts/api-server/src/services/playwright-health-alerts', () => ({
  alertStaleLockSweep: vi.fn().mockResolvedValue(undefined),
}));

import {
  releaseAllLocksForThisInstance,
  SERVER_INSTANCE_ID,
} from '../../artifacts/api-server/src/services/agent-idempotency';

function findReleaseCall(): { sql: string; params: unknown[] } | undefined {
  for (const call of poolQueryMock.mock.calls) {
    const [sql, params] = call as [string, unknown[]];
    if (
      typeof sql === 'string' &&
      /DELETE FROM agent_distributed_locks/i.test(sql) &&
      /server_instance_id\s*=\s*\$1/.test(sql) &&
      Array.isArray(params) &&
      params.length === 1 &&
      params[0] === SERVER_INSTANCE_ID
    ) {
      return { sql, params };
    }
  }
  return undefined;
}

describe('releaseAllLocksForThisInstance', () => {
  beforeEach(() => {
    poolQueryMock.mockReset();
  });

  it('issues DELETE WHERE server_instance_id = SERVER_INSTANCE_ID against the pool', async () => {
    poolQueryMock.mockResolvedValueOnce({ rowCount: 3, rows: [] });

    const released = await releaseAllLocksForThisInstance();

    expect(released).toBe(3);
    expect(poolQueryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = poolQueryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/DELETE FROM agent_distributed_locks/i);
    expect(sql).toMatch(/WHERE\s+server_instance_id\s*=\s*\$1/i);
    expect(params).toEqual([SERVER_INSTANCE_ID]);
  });

  it('returns 0 and swallows errors so a shutdown handler never throws', async () => {
    poolQueryMock.mockRejectedValueOnce(new Error('boom'));
    const released = await releaseAllLocksForThisInstance();
    expect(released).toBe(0);
  });
});

describe('AgentLockManager shutdown handler — SIGTERM', () => {
  let priorSigtermListeners: NodeJS.SignalsListener[] = [];
  let priorSigintListeners: NodeJS.SignalsListener[] = [];
  let priorBeforeExitListeners: NodeJS.BeforeExitListener[] = [];

  beforeEach(() => {
    poolQueryMock.mockReset();
    // Default: every pool query (boot sweep, heartbeat, release) resolves
    // empty. The release-call assertion looks specifically for the DELETE
    // tagged with SERVER_INSTANCE_ID so other queries don't false-match.
    poolQueryMock.mockResolvedValue({ rowCount: 0, rows: [] });

    // The lockManager constructor installs SIGTERM/SIGINT/beforeExit
    // handlers on the live process object. Snapshot any handlers Vitest or
    // Node already installed so we can restore them after the test, and
    // detach them while the test runs so process.emit('SIGTERM') doesn't
    // perturb the test runner.
    priorSigtermListeners = process.listeners('SIGTERM') as NodeJS.SignalsListener[];
    priorSigintListeners = process.listeners('SIGINT') as NodeJS.SignalsListener[];
    priorBeforeExitListeners = process.listeners('beforeExit') as NodeJS.BeforeExitListener[];
    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('beforeExit');
  });

  afterEach(() => {
    // Strip whatever listeners the lockManager added and restore the
    // pre-test set so subsequent tests / the runner are unaffected.
    process.removeAllListeners('SIGTERM');
    process.removeAllListeners('SIGINT');
    process.removeAllListeners('beforeExit');
    for (const l of priorSigtermListeners) process.on('SIGTERM', l);
    for (const l of priorSigintListeners) process.on('SIGINT', l);
    for (const l of priorBeforeExitListeners) process.on('beforeExit', l);
  });

  it('runs releaseAllLocksForThisInstance when SIGTERM is emitted', async () => {
    // Importing the module constructs the singleton AgentLockManager, which
    // installs the shutdown handlers we want to exercise.
    await import('../../artifacts/api-server/src/services/agent-locks');

    // Sanity check: the constructor actually wired a SIGTERM listener.
    expect(process.listenerCount('SIGTERM')).toBeGreaterThanOrEqual(1);

    // Fire SIGTERM. process.emit synchronously invokes listeners; the
    // listener kicks off an async release of every lock owned by this
    // SERVER_INSTANCE_ID.
    process.emit('SIGTERM' as NodeJS.Signals);

    // Wait for the DELETE … WHERE server_instance_id = $1 query to land
    // on the mocked pool. vi.waitFor polls the assertion until it passes
    // or the timeout elapses.
    await vi.waitFor(
      () => {
        const call = findReleaseCall();
        expect(call, 'expected releaseAllLocksForThisInstance DELETE on the pool').toBeTruthy();
      },
      { timeout: 2000, interval: 10 },
    );
  });
});
