/**
 * Integration-style tests for reconcileHandoffs + reconcileAndAlertDrift
 * (Task #265). These use a richer in-memory fake of `db` so we can prove
 * the back-fill code path actually inserts a 'completed' pickup row and
 * that the drift counter + trustee_action_required notification fire
 * end-to-end — paths that the original same-module-mock approach can't
 * reach.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Col = { _col: true; name: string };
const col = (name: string): Col => ({ _col: true, name });

const TABLES = {
  agentTasks: {
    _table: 'agentTasks',
    id: col('id'),
    status: col('status'),
    agentId: col('agentId'),
    createdAt: col('createdAt'),
    parentTaskId: col('parentTaskId'),
    crossDivisionFrom: col('crossDivisionFrom'),
  },
  crossDivisionHandoffs: {
    _table: 'crossDivisionHandoffs',
    id: col('id'),
    state: col('state'),
    deadline: col('deadline'),
    sourceTaskId: col('sourceTaskId'),
    sourceArtifactRef: col('sourceArtifactRef'),
    sourceAgent: col('sourceAgent'),
    createdAt: col('createdAt'),
  },
  crossDivisionPickups: {
    _table: 'crossDivisionPickups',
    id: col('id'),
    handoffId: col('handoffId'),
    consumerAgent: col('consumerAgent'),
    status: col('status'),
    startedAt: col('startedAt'),
    completedAt: col('completedAt'),
    derivedTaskId: col('derivedTaskId'),
    derivedArtifactUrl: col('derivedArtifactUrl'),
    derivedDriveFileId: col('derivedDriveFileId'),
    notes: col('notes'),
  },
};

vi.mock('@shared/schema', () => ({
  agentTasks: TABLES.agentTasks,
  crossDivisionHandoffs: TABLES.crossDivisionHandoffs,
  crossDivisionPickups: TABLES.crossDivisionPickups,
  agentRegistry: {},
  crossDivisionHealthSnapshots: {},
  crossDivisionIntegrityReports: {},
  sentinelNotifications: {},
}));

// We deliberately do NOT mock 'drizzle-orm' here. vitest's mock resolution
// for that bare specifier never fires inside the api-server module graph
// (path resolution lands on the pnpm-symlinked copy under
// artifacts/api-server/node_modules), so any factory we register is silently
// ignored. Instead, evalPred below knows how to interpret real drizzle SQL
// objects (the `queryChunks` shape) and our own fake column markers, which
// gives us actual filter behaviour against the in-memory store.

type StoreKey = 'agentTasks' | 'crossDivisionHandoffs' | 'crossDivisionPickups';
const store: Record<StoreKey, any[]> = {
  agentTasks: [],
  crossDivisionHandoffs: [],
  crossDivisionPickups: [],
};

function tableKey(t: any): StoreKey {
  return t._table as StoreKey;
}

function toCmp(v: any): any {
  return v instanceof Date ? v.getTime() : v;
}

function evalPred(pred: any, row: any): boolean {
  if (!pred) return true;
  if (pred.queryChunks) return evalDrizzleSql(pred, row);
  switch (pred.op) {
    case 'and': return pred.args.every((p: any) => evalPred(p, row));
    case 'or': return pred.args.some((p: any) => evalPred(p, row));
    case 'eq': return toCmp(row[pred.a.name]) === toCmp(pred.b);
    case 'lt': return toCmp(row[pred.a.name]) < toCmp(pred.b);
    case 'gte': return toCmp(row[pred.a.name]) >= toCmp(pred.b);
    case 'in': return pred.b.includes(row[pred.a.name]);
    case 'notnull': return row[pred.a.name] != null;
    default: return true;
  }
}

// Real drizzle SQL chunks look like:
//   { queryChunks: [Param("("), <sub_sql>, Param(" and "), <sub_sql>, Param(")")] }
// Binary comparisons:
//   { queryChunks: [Param(""), col, Param(" < "), value, Param("")] }
// inArray flattens the values inline:
//   { queryChunks: [Param(""), col, Param(" in ("), val1, Param(", "), val2, ..., Param(")"), Param("")] }
function paramText(c: any): string | null {
  return c && Array.isArray(c.value) && typeof c.value[0] === 'string' ? c.value[0] : null;
}

function evalDrizzleSql(sql: any, row: any): boolean {
  let chunks: any[] = sql.queryChunks ?? [];
  // Strip leading/trailing parens or empty params for either combinator or binary form.
  let inner = chunks.slice();
  while (inner.length > 0) {
    const ft = paramText(inner[0]);
    const lt2 = paramText(inner[inner.length - 1]);
    if (ft === '(' || ft === '') inner = inner.slice(1);
    else if (lt2 === ')' || lt2 === '') inner = inner.slice(0, -1);
    else break;
  }
  // After paren stripping, drizzle's and()/or() leaves a single nested SQL
  // whose own queryChunks hold the combinator interleaving. Unwrap it.
  while (inner.length === 1 && inner[0] && Array.isArray(inner[0].queryChunks)) {
    chunks = inner[0].queryChunks;
    inner = chunks.slice();
    while (inner.length > 0) {
      const ft = paramText(inner[0]);
      const lt2 = paramText(inner[inner.length - 1]);
      if (ft === '(' || ft === '') inner = inner.slice(1);
      else if (lt2 === ')' || lt2 === '') inner = inner.slice(0, -1);
      else break;
    }
  }

  // Combinator: split on " and " / " or " params at the top level.
  const isAnd = inner.some(c => paramText(c) === ' and ');
  const isOr = inner.some(c => paramText(c) === ' or ');
  if (isAnd || isOr) {
    const subs: any[] = [];
    let curr: any[] = [];
    for (const c of inner) {
      const t = paramText(c);
      if (t === ' and ' || t === ' or ') {
        subs.push(curr.length === 1 ? curr[0] : { queryChunks: curr });
        curr = [];
      } else {
        curr.push(c);
      }
    }
    if (curr.length > 0) subs.push(curr.length === 1 ? curr[0] : { queryChunks: curr });
    const fn = isAnd ? subs.every.bind(subs) : subs.some.bind(subs);
    return fn((s: any) => evalPred(s, row));
  }

  // Binary comparison or inArray: filter out empty params, find the operator param.
  const meaningful = inner.filter(c => {
    const t = paramText(c);
    return !(t === '' || t === '(' || t === ')' || t === ', ');
  });
  if (meaningful.length < 2) return true;
  const col = meaningful.find(c => c && c._col === true);
  const opChunk = meaningful.find(c => {
    const t = paramText(c);
    return typeof t === 'string' && t.trim().length > 0;
  });
  if (!col || !opChunk) return true;
  const op = (paramText(opChunk) ?? '').trim();
  const valueChunks = meaningful.filter(c => c !== col && c !== opChunk && paramText(c) === null);
  const rowVal = row[col.name];
  switch (op) {
    case '<': return toCmp(rowVal) < toCmp(valueChunks[0]);
    case '<=': return toCmp(rowVal) <= toCmp(valueChunks[0]);
    case '>': return toCmp(rowVal) > toCmp(valueChunks[0]);
    case '>=': return toCmp(rowVal) >= toCmp(valueChunks[0]);
    case '=': return toCmp(rowVal) === toCmp(valueChunks[0]);
    case '<>': case '!=': return toCmp(rowVal) !== toCmp(valueChunks[0]);
    case 'in':
    case 'in (':
      // valueChunks may already include the array contents; if a single Array was
      // passed (drizzle's array-in path), use that; otherwise treat each chunk
      // as an individual literal.
      if (valueChunks.length === 1 && Array.isArray(valueChunks[0])) {
        return valueChunks[0].includes(rowVal);
      }
      return valueChunks.some(v => toCmp(v) === toCmp(rowVal));
    case 'is not null': return rowVal != null;
    default: return true;
  }
}

function makeSelect() {
  let table: any;
  let pred: any;
  let lim: number | undefined;
  function execute() {
    const rows = store[tableKey(table)].filter(r => evalPred(pred, r));
    return Promise.resolve(typeof lim === 'number' ? rows.slice(0, lim) : rows);
  }
  const builder: any = {
    from(t: any) { table = t; return builder; },
    where(p: any) { pred = p; return builder; },
    orderBy() { return builder; },
    limit(n: number) { lim = n; return execute(); },
    then(resolve: any, reject: any) { return execute().then(resolve, reject); },
  };
  return builder;
}

function makeInsert(table: any) {
  let vals: any;
  let conflict: 'doNothing' | { update: any } | null = null;
  const builder: any = {
    values(v: any) { vals = v; return builder; },
    onConflictDoNothing() { conflict = 'doNothing'; return builder; },
    onConflictDoUpdate(opts: any) { conflict = { update: opts.set }; return builder; },
    returning() {
      const tk = tableKey(table);
      const id = vals.id ?? `${tk}_${Math.random().toString(36).slice(2, 9)}`;
      const now = new Date();
      const row: any = {
        id,
        startedAt: now,
        createdAt: vals.createdAt ?? now,
        updatedAt: vals.updatedAt ?? now,
        ...vals,
      };

      if (tk === 'crossDivisionPickups' && conflict && typeof conflict === 'object') {
        const existing = store.crossDivisionPickups.find(
          p => p.handoffId === row.handoffId && p.consumerAgent === row.consumerAgent,
        );
        if (existing) {
          // Simplified monotonic-status logic mirroring the real SQL CASE.
          if (existing.status !== 'failed' && vals.status === 'completed') existing.status = 'completed';
          else if (vals.status && existing.status === 'started') existing.status = vals.status;
          if (vals.derivedTaskId && !existing.derivedTaskId) existing.derivedTaskId = vals.derivedTaskId;
          if (vals.derivedArtifactUrl && !existing.derivedArtifactUrl) existing.derivedArtifactUrl = vals.derivedArtifactUrl;
          if (vals.derivedDriveFileId && !existing.derivedDriveFileId) existing.derivedDriveFileId = vals.derivedDriveFileId;
          if (vals.notes && !existing.notes) existing.notes = vals.notes;
          if (!existing.completedAt && (vals.status === 'completed' || vals.status === 'failed')) {
            existing.completedAt = vals.completedAt ?? new Date();
          }
          return Promise.resolve([{ ...existing }]);
        }
      }

      if (tk === 'crossDivisionHandoffs' && conflict === 'doNothing') {
        const dup = store.crossDivisionHandoffs.find(
          h => (vals.sourceTaskId && h.sourceTaskId === vals.sourceTaskId) ||
               (vals.sourceArtifactRef && h.sourceArtifactRef === vals.sourceArtifactRef),
        );
        if (dup) return Promise.resolve([]);
      }

      store[tk].push(row);
      return Promise.resolve([row]);
    },
  };
  return builder;
}

function makeUpdate(table: any) {
  let setObj: any;
  const builder: any = {
    set(s: any) { setObj = s; return builder; },
    where(p: any) {
      const tk = tableKey(table);
      const matches = store[tk].filter(r => evalPred(p, r));
      for (const r of matches) {
        for (const [k, v] of Object.entries(setObj)) {
          if (v && typeof v === 'object' && (v as any)._sql) continue;
          (r as any)[k] = v;
        }
      }
      return Promise.resolve();
    },
  };
  return builder;
}

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    select: () => makeSelect(),
    insert: (t: any) => makeInsert(t),
    update: (t: any) => makeUpdate(t),
  },
}));

vi.mock('../../artifacts/api-server/src/index', () => ({ log: () => {} }));

const sentinelNotify = vi.fn(async () => {});
vi.mock('../../artifacts/api-server/src/services/sentinel', () => ({
  sentinel: { notify: sentinelNotify },
}));

const sendToTrusteeMock = vi.fn(async () => true);
vi.mock('../../artifacts/api-server/src/services/openclaw', () => ({
  sendToTrustee: sendToTrusteeMock,
}));

const notifyTrusteeActionMock = vi.fn(async () => ({
  dashboard: { recipients: 1, created: 1 },
  telegram: { attempted: false, ok: false },
  whatsapp: { attempted: false, ok: false },
  dedupe: { send: true, reason: 'first_fire' },
}));
vi.mock('../../artifacts/api-server/src/services/trustee-alerts', () => ({
  notifyTrusteeAction: notifyTrusteeActionMock,
}));

beforeEach(() => {
  store.agentTasks.length = 0;
  store.crossDivisionHandoffs.length = 0;
  store.crossDivisionPickups.length = 0;
  sentinelNotify.mockClear();
  sendToTrusteeMock.mockClear();
  sendToTrusteeMock.mockImplementation(async () => true);
  notifyTrusteeActionMock.mockClear();
});

function seedHandoff(overrides: Partial<any> = {}) {
  const row = {
    id: overrides.id ?? `h_${Math.random().toString(36).slice(2, 7)}`,
    state: 'open',
    sourceAgent: 'MUSE',
    sourceDivision: 'marketing',
    sourceTaskId: 'src_default',
    sourceArtifactRef: 'ref_default',
    consumerAgents: ['DAEDALUS'],
    slaMinutes: 720,
    deadline: new Date(Date.now() + 60 * 60_000),
    driveUrl: null,
    driveFileId: null,
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.crossDivisionHandoffs.push(row);
  return row;
}

function seedTask(overrides: Partial<any> = {}) {
  const row = {
    id: overrides.id ?? `t_${Math.random().toString(36).slice(2, 7)}`,
    status: 'completed',
    agentId: 'DAEDALUS',
    parentTaskId: null,
    crossDivisionFrom: null,
    createdAt: new Date(),
    outputUrl: null,
    outputDriveFileId: null,
    ...overrides,
  };
  store.agentTasks.push(row);
  return row;
}

describe('reconcileHandoffs — back-fill path (integration)', () => {
  it('inserts a completed pickup row when a downstream agentTask matches an open handoff', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    const handoff = seedHandoff({
      id: 'handoff_backfill',
      sourceTaskId: 'task_source',
      consumerAgents: ['DAEDALUS'],
    });
    seedTask({
      id: 'task_consumer',
      agentId: 'DAEDALUS',
      parentTaskId: 'task_source',
      outputUrl: 'https://example.com/out',
      outputDriveFileId: 'file_xyz',
    });

    const result = await reconcileHandoffs(2);

    expect(result.scanned).toBe(1);
    expect(result.backfilled).toBe(1);
    expect(result.drift).toBe(0);
    expect(result.details).toEqual([
      {
        handoffId: 'handoff_backfill',
        consumerAgent: 'DAEDALUS',
        derivedTaskId: 'task_consumer',
        reason: 'backfilled_completion',
      },
    ]);

    const pickups = store.crossDivisionPickups.filter(p => p.handoffId === handoff.id);
    expect(pickups).toHaveLength(1);
    expect(pickups[0]).toMatchObject({
      handoffId: 'handoff_backfill',
      consumerAgent: 'DAEDALUS',
      status: 'completed',
      derivedTaskId: 'task_consumer',
      derivedArtifactUrl: 'https://example.com/out',
      derivedDriveFileId: 'file_xyz',
    });
    expect(pickups[0].completedAt).toBeInstanceOf(Date);

    // Single-consumer handoff with that consumer completed → state rolls to 'completed'.
    expect(store.crossDivisionHandoffs[0].state).toBe('completed');
  });

  it('honours crossDivisionFrom as a fallback when parentTaskId is null', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({ id: 'h_xdiv', sourceTaskId: 'src_xdiv', consumerAgents: ['JURIS'] });
    seedTask({
      id: 't_xdiv',
      agentId: 'JURIS',
      parentTaskId: null,
      crossDivisionFrom: 'src_xdiv',
    });

    const result = await reconcileHandoffs(2);
    expect(result.backfilled).toBe(1);
    expect(store.crossDivisionPickups[0]).toMatchObject({
      handoffId: 'h_xdiv',
      consumerAgent: 'JURIS',
      status: 'completed',
    });
  });

  it('skips back-fill when the completed task agent is not in the handoff consumer list', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({ id: 'h_skip', sourceTaskId: 'src_skip', consumerAgents: ['JURIS'] });
    seedTask({ id: 't_skip', agentId: 'PIXEL', parentTaskId: 'src_skip' });

    const result = await reconcileHandoffs(2);
    expect(result.backfilled).toBe(0);
    expect(store.crossDivisionPickups).toHaveLength(0);
  });

  it('does not double-record a pickup that is already completed', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({ id: 'h_done', sourceTaskId: 'src_done', state: 'completed', consumerAgents: ['DAEDALUS'] });
    store.crossDivisionPickups.push({
      id: 'p_existing',
      handoffId: 'h_done',
      consumerAgent: 'DAEDALUS',
      status: 'completed',
      derivedTaskId: 'old_task',
      derivedArtifactUrl: null,
      derivedDriveFileId: null,
      notes: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });
    seedTask({ id: 't_new', agentId: 'DAEDALUS', parentTaskId: 'src_done' });

    const result = await reconcileHandoffs(2);
    expect(result.backfilled).toBe(0);
    expect(store.crossDivisionPickups).toHaveLength(1);
    expect(store.crossDivisionPickups[0].derivedTaskId).toBe('old_task');
  });
});

describe('reconcileHandoffs — drift detection (integration)', () => {
  it('counts a stale, past-deadline handoff with at least one missing consumer pickup as drift', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_stale',
      state: 'open',
      sourceTaskId: 'src_stale',
      consumerAgents: ['JURIS', 'DAEDALUS'],
      deadline: new Date(Date.now() - 60 * 60_000),
    });
    // DAEDALUS picked up; JURIS is the missing pickup that drives drift.
    store.crossDivisionPickups.push({
      id: 'p_anti',
      handoffId: 'h_stale',
      consumerAgent: 'DAEDALUS',
      status: 'completed',
      derivedTaskId: 't_a',
      derivedArtifactUrl: null,
      derivedDriveFileId: null,
      notes: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });

    const result = await reconcileHandoffs(2);
    expect(result.drift).toBe(1);
  });

  it('does not count a stale handoff as drift when every consumer has a completed pickup', async () => {
    const { reconcileHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_full',
      state: 'overdue',
      sourceTaskId: 'src_full',
      consumerAgents: ['JURIS'],
      deadline: new Date(Date.now() - 60 * 60_000),
    });
    store.crossDivisionPickups.push({
      id: 'p_juris',
      handoffId: 'h_full',
      consumerAgent: 'JURIS',
      status: 'completed',
      derivedTaskId: 't_j',
      derivedArtifactUrl: null,
      derivedDriveFileId: null,
      notes: null,
      startedAt: new Date(),
      completedAt: new Date(),
    });

    const result = await reconcileHandoffs(2);
    expect(result.drift).toBe(0);
  });
});

describe('reconcileAndAlertDrift — drift fires trustee_action_required', () => {
  it('fires a handoff_drift trustee notification when reconcile reports drift', async () => {
    const { reconcileAndAlertDrift } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_drift_alert',
      state: 'open',
      sourceTaskId: 'src_alert',
      consumerAgents: ['JURIS'],
      deadline: new Date(Date.now() - 90 * 60_000),
    });

    const result = await reconcileAndAlertDrift(2);

    expect(result.drift).toBe(1);
    expect(result.notified).toBe(true);
    expect(notifyTrusteeActionMock).toHaveBeenCalledTimes(1);
    const call = notifyTrusteeActionMock.mock.calls[0][0] as any;
    expect(call.alertType).toBe('handoff_drift');
    expect(call.fromAgent).toBe('SENTINEL');
    expect(call.entity).toBe('cross_division');
    expect(call.severity).toBe('normal');
    expect(call.title).toContain('1 handoff');
    expect(call.fingerprintInput).toBe('drift=1,backfilled=0');
  });

  it('escalates severity to high when drift count crosses the threshold', async () => {
    const { reconcileAndAlertDrift } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    for (let i = 0; i < 5; i++) {
      seedHandoff({
        id: `h_burst_${i}`,
        sourceTaskId: `src_burst_${i}`,
        sourceArtifactRef: `ref_burst_${i}`,
        consumerAgents: ['JURIS'],
        deadline: new Date(Date.now() - 90 * 60_000),
      });
    }

    const result = await reconcileAndAlertDrift(2);

    expect(result.drift).toBe(5);
    expect(notifyTrusteeActionMock).toHaveBeenCalledTimes(1);
    expect((notifyTrusteeActionMock.mock.calls[0][0] as any).severity).toBe('high');
  });

  it('does not fire a trustee notification when there is no drift', async () => {
    const { reconcileAndAlertDrift } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    const result = await reconcileAndAlertDrift(2);

    expect(result.drift).toBe(0);
    expect(result.notified).toBe(false);
    expect(notifyTrusteeActionMock).not.toHaveBeenCalled();
  });
});

describe('sweepOverdueHandoffs — marks past-deadline rows overdue (Task #273)', () => {
  it('flips a past-deadline open handoff to overdue and fires sentinel + trustee once', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_overdue_open',
      state: 'open',
      sourceAgent: 'MUSE',
      consumerAgents: ['DAEDALUS', 'JURIS'],
      deadline: new Date(Date.now() - 30 * 60_000),
      driveUrl: 'https://drive.example/out',
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(1);
    expect(store.crossDivisionHandoffs[0].state).toBe('overdue');

    expect(sentinelNotify).toHaveBeenCalledTimes(1);
    const notifyArg = sentinelNotify.mock.calls[0][0] as Record<string, unknown>;
    expect(notifyArg.type).toBe('system_alert');
    expect(notifyArg.agentId).toBe('SENTINEL');
    expect(String(notifyArg.title)).toContain('MUSE');
    expect(String(notifyArg.message)).toContain('DAEDALUS');
    expect(String(notifyArg.message)).toContain('JURIS');

    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    const trusteeArgs = sendToTrusteeMock.mock.calls[0];
    expect(trusteeArgs[0]).toBe('CROSS-DIVISION');
    expect(String(trusteeArgs[1])).toContain('MUSE');
    expect(trusteeArgs[2]).toBe('high');
  });

  it('also sweeps picked_up and derived past-deadline rows', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_picked',
      state: 'picked_up',
      sourceTaskId: 's1',
      sourceArtifactRef: 'r1',
      deadline: new Date(Date.now() - 20 * 60_000),
    });
    seedHandoff({
      id: 'h_derived',
      state: 'derived',
      sourceTaskId: 's2',
      sourceArtifactRef: 'r2',
      deadline: new Date(Date.now() - 20 * 60_000),
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(2);
    expect(store.crossDivisionHandoffs.every(h => h.state === 'overdue')).toBe(true);
    expect(sentinelNotify).toHaveBeenCalledTimes(2);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(2);
  });

  it('leaves a completed handoff alone even if its deadline has passed', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_done',
      state: 'completed',
      sourceTaskId: 'src_done',
      sourceArtifactRef: 'ref_done',
      deadline: new Date(Date.now() - 2 * 60 * 60_000),
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(0);
    expect(store.crossDivisionHandoffs[0].state).toBe('completed');
    expect(sentinelNotify).not.toHaveBeenCalled();
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it('ignores future-deadline open handoffs', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_future',
      state: 'open',
      deadline: new Date(Date.now() + 60 * 60_000),
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(0);
    expect(store.crossDivisionHandoffs[0].state).toBe('open');
    expect(sentinelNotify).not.toHaveBeenCalled();
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it('does not re-fire alerts on a row that is already marked overdue', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');

    seedHandoff({
      id: 'h_already_overdue',
      state: 'overdue',
      deadline: new Date(Date.now() - 4 * 60 * 60_000),
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(0);
    expect(sentinelNotify).not.toHaveBeenCalled();
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it('still reports markedOverdue when the trustee channel throws', async () => {
    const { sweepOverdueHandoffs } = await import('../../artifacts/api-server/src/services/cross-division-handoff');
    sendToTrusteeMock.mockRejectedValueOnce(new Error('trustee channel offline'));

    seedHandoff({
      id: 'h_trustee_fail',
      state: 'open',
      deadline: new Date(Date.now() - 15 * 60_000),
    });

    const result = await sweepOverdueHandoffs();

    expect(result.markedOverdue).toBe(1);
    expect(store.crossDivisionHandoffs[0].state).toBe('overdue');
    expect(sentinelNotify).toHaveBeenCalledTimes(1);
  });
});
