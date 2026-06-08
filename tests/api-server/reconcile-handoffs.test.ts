import { describe, it, expect, vi, beforeEach } from 'vitest';

const completedTasks: any[] = [];
const staleHandoffs: any[] = [];
const handoffsByTask = new Map<string, any>();

// Sequence of select-builder behaviors. The reconcile flow issues, in order:
//   1. select agentTasks (await directly)
//   2. for each task: select existing pickup with .limit(1)
//   3. select stale handoffs (await directly)
//   4. for each stale: select pickups (await directly, no limit)
function makeBuilder(rows: any[]) {
  const builder: any = {
    from: () => builder,
    where: () => builder,
    limit: async () => rows,
    then: (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject),
  };
  return builder;
}

vi.mock('../../artifacts/api-server/src/db', () => {
  let call = 0;
  return {
    db: {
      select: () => {
        call++;
        if (call === 1) return makeBuilder(completedTasks);
        // After tasks, the next N calls correspond to existing-pickup lookups.
        if (call <= 1 + completedTasks.length) return makeBuilder([]);
        // Then the stale-handoffs select.
        if (call === 2 + completedTasks.length) return makeBuilder(staleHandoffs);
        // Subsequent calls are per-stale pickups lookups.
        return makeBuilder([]);
      },
    },
    __resetCounter: () => { call = 0; },
  };
});

vi.mock('@shared/schema', () => ({
  agentTasks: { status: 'status', createdAt: 'createdAt' },
  crossDivisionHandoffs: { state: 'state', deadline: 'deadline' },
  crossDivisionPickups: { handoffId: 'handoffId', consumerAgent: 'consumerAgent' },
  agentRegistry: {},
  crossDivisionHealthSnapshots: {},
  crossDivisionIntegrityReports: {},
  sentinelNotifications: {},
}));

vi.mock('drizzle-orm', () => ({
  and: (...args: any[]) => ({ op: 'and', args }),
  eq: (a: any, b: any) => ({ op: 'eq', a, b }),
  gte: (a: any, b: any) => ({ op: 'gte', a, b }),
  lt: (a: any, b: any) => ({ op: 'lt', a, b }),
  inArray: (a: any, b: any) => ({ op: 'in', a, b }),
  desc: (x: any) => x,
  isNotNull: (x: any) => x,
  sql: () => ({}),
  or: (...args: any[]) => ({ op: 'or', args }),
}));

vi.mock('../../artifacts/api-server/src/index', () => ({ log: () => {} }));

const findHandoffMock = vi.fn(async (sourceId: string) => handoffsByTask.get(sourceId) ?? null);
const recordPickupMock = vi.fn(async (input: any) => ({ id: `p_${Math.random()}`, ...input }));

vi.mock('../../artifacts/api-server/src/services/cross-division-handoff', async () => {
  const actual = await vi.importActual<any>('../../artifacts/api-server/src/services/cross-division-handoff');
  return {
    ...actual,
    findHandoffBySourceTask: findHandoffMock,
    recordPickup: recordPickupMock,
  };
});

beforeEach(async () => {
  completedTasks.length = 0;
  staleHandoffs.length = 0;
  handoffsByTask.clear();
  findHandoffMock.mockClear();
  recordPickupMock.mockClear();
  const dbMod: any = await import('../../artifacts/api-server/src/db');
  dbMod.__resetCounter?.();
});

describe('reconcileHandoffs', () => {
  it('returns zero counts when there are no completed tasks and no stale handoffs', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');
    const result = await reconcileHandoffs(2);

    expect(result.scanned).toBe(0);
    expect(result.backfilled).toBe(0);
    expect(result.drift).toBe(0);
    expect(result.details).toEqual([]);
  });

  it('skips tasks with no parentTaskId / crossDivisionFrom (nothing to back-fill)', async () => {
    completedTasks.push({
      id: 'task_orphan',
      status: 'completed',
      agentId: 'forge',
      parentTaskId: null,
      crossDivisionFrom: null,
      createdAt: new Date(),
    });

    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');
    const result = await reconcileHandoffs(2);

    expect(result.scanned).toBe(1);
    expect(result.backfilled).toBe(0);
    expect(recordPickupMock).not.toHaveBeenCalled();
  });
});
