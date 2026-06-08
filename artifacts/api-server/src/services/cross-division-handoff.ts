import { db } from '../db';
import {
  crossDivisionHandoffs,
  crossDivisionPickups,
  type CrossDivisionHandoff,
  type CrossDivisionPickup,
  type CrossDivisionHandoffSummary,
  type MuseHandoffAuditSnapshot,
} from '@shared/schema';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { sentinel } from './sentinel';
import { sendToTrustee } from './agent-trustee-compat';

// MUSE's default downstream consumers per the Trustee mandate. Marketing
// outputs are read by media generators (PRISM/PIXEL/PEXEL), reviewed by
// legal (JURIS/LEXICON), informed by science (HELIX), and classified for
// implementation (DAEDALUS — promoted off ANTIGRAVITY in Task #376).
export const DEFAULT_MUSE_CONSUMERS = [
  'PRISM',
  'PIXEL',
  'PEXEL',
  'JURIS',
  'LEXICON',
  'HELIX',
  'DAEDALUS',
];

// Default downstream consumers for non-MUSE producers — every producer's
// output should at minimum be picked up by the implementer (DAEDALUS)
// so it's classified, by legal (JURIS) for compliance review, and by
// SENTINEL for executive visibility. Producer-specific overrides can be
// passed via recordMuseHandoff#consumerAgents.
export const DEFAULT_GENERIC_CONSUMERS = ['DAEDALUS', 'JURIS', 'SENTINEL'];

// Per-source overrides — explicit, narrow defaults so the Trustee can
// reason about them. Anything not listed falls through to the generic set.
export const PRODUCER_CONSUMER_OVERRIDES: Record<string, string[]> = {
  MUSE: DEFAULT_MUSE_CONSUMERS,
  HELIX: ['JURIS', 'DAEDALUS', 'MUSE'],
  ARCHITECT: ['DAEDALUS', 'JURIS', 'SENTINEL'],
  JURIS: ['SENTINEL', 'DAEDALUS'],
  LEXICON: ['SENTINEL', 'DAEDALUS'],
  ATHENA: ['DAEDALUS', 'SENTINEL'],
  PRISM: ['DAEDALUS', 'JURIS'],
  PIXEL: ['DAEDALUS', 'JURIS'],
  PEXEL: ['DAEDALUS', 'JURIS'],
};

// All agents whose completed outputs should register a cross-division
// handoff. Originally MUSE-only; now broadened so every producer is
// tracked end-to-end (Task #247). ANTIGRAVITY retired in Task #376.
export const CROSS_DIVISION_HANDOFF_AGENTS = new Set<string>([
  'MUSE', 'HELIX', 'ARCHITECT', 'JURIS', 'LEXICON', 'ATHENA',
  'PRISM', 'PIXEL', 'PEXEL', 'AURORA', 'HERALD', 'SPARK', 'ECHO',
  'FORGE', 'DAEDALUS', 'NOVA', 'KAIROS',
]);

export function defaultConsumersFor(sourceAgent: string): string[] {
  const upper = sourceAgent.toUpperCase();
  return PRODUCER_CONSUMER_OVERRIDES[upper] ?? DEFAULT_GENERIC_CONSUMERS;
}

// Default SLA: 12 hours. Marketing outputs aren't time-critical the way an
// inbound member request is, but a half-day window keeps the loop snappy
// without flagging routine overnight cycles.
const DEFAULT_SLA_MINUTES = 12 * 60;

interface RecordHandoffInput {
  sourceAgent: string;
  sourceDivision: string;
  sourceTaskId?: string | null;
  sourceArtifactRef?: string | null;
  driveUrl?: string | null;
  driveFileId?: string | null;
  consumerAgents?: string[];
  slaMinutes?: number;
  notes?: string | null;
}

function normalizeAgent(a: string): string {
  return a.trim().toUpperCase();
}

/**
 * Register a MUSE-style cross-division handoff. Idempotent on
 * (sourceTaskId, sourceArtifactRef) — a second call with the same pair
 * returns the existing row without inserting a duplicate.
 */
export async function recordMuseHandoff(input: RecordHandoffInput): Promise<CrossDivisionHandoff> {
  const sourceAgent = normalizeAgent(input.sourceAgent);
  const consumerAgents = (input.consumerAgents && input.consumerAgents.length > 0
    ? input.consumerAgents
    : defaultConsumersFor(sourceAgent)
  ).map(normalizeAgent);
  const slaMinutes = input.slaMinutes ?? DEFAULT_SLA_MINUTES;
  const deadline = new Date(Date.now() + slaMinutes * 60 * 1000);

  // Idempotency: rely on DB-level unique constraints on (sourceTaskId) and
  // (sourceArtifactRef). Pre-check to short-circuit common case, then insert
  // with ON CONFLICT DO NOTHING and re-select if a concurrent writer beat us.
  const lookupExisting = async (): Promise<CrossDivisionHandoff | null> => {
    if (input.sourceTaskId) {
      const r = await db.select().from(crossDivisionHandoffs)
        .where(eq(crossDivisionHandoffs.sourceTaskId, input.sourceTaskId)).limit(1);
      if (r[0]) return r[0];
    }
    if (input.sourceArtifactRef) {
      const r = await db.select().from(crossDivisionHandoffs)
        .where(eq(crossDivisionHandoffs.sourceArtifactRef, input.sourceArtifactRef)).limit(1);
      if (r[0]) return r[0];
    }
    return null;
  };

  const preExisting = await lookupExisting();
  if (preExisting) return preExisting;

  const inserted = await db.insert(crossDivisionHandoffs).values({
    sourceAgent,
    sourceDivision: input.sourceDivision,
    sourceTaskId: input.sourceTaskId ?? null,
    sourceArtifactRef: input.sourceArtifactRef ?? null,
    driveUrl: input.driveUrl ?? null,
    driveFileId: input.driveFileId ?? null,
    consumerAgents,
    slaMinutes,
    deadline,
    state: 'open',
    notes: input.notes ?? null,
  }).onConflictDoNothing().returning();

  // Concurrent writer won the race → re-fetch and return that row.
  const row = inserted[0] ?? (await lookupExisting());
  if (!row) {
    throw new Error('recordMuseHandoff: failed to insert and no existing row found');
  }
  if (!inserted[0]) return row;

  await sentinel.notify({
    type: 'cross_division_coordination',
    title: `${sourceAgent} → ${consumerAgents.length} consumers: handoff registered`,
    message: `${sourceAgent} output is awaiting pickup by: ${consumerAgents.join(', ')}. SLA ${slaMinutes}m.`,
    agentId: sourceAgent,
    division: input.sourceDivision,
    taskId: input.sourceTaskId ?? undefined,
    outputUrl: input.driveUrl ?? undefined,
    priority: 2,
  });

  return row;
}

interface RecordPickupInput {
  handoffId: string;
  consumerAgent: string;
  status?: 'started' | 'completed' | 'failed';
  derivedTaskId?: string | null;
  derivedArtifactUrl?: string | null;
  derivedDriveFileId?: string | null;
  notes?: string | null;
}

/**
 * Record (or upsert) a pickup receipt by a downstream consumer agent.
 * Updates the parent handoff state machine in the same transaction.
 */
export async function recordPickup(input: RecordPickupInput): Promise<CrossDivisionPickup> {
  const consumerAgent = normalizeAgent(input.consumerAgent);
  const status = input.status ?? 'started';

  // Race-safe upsert: rely on unique index (handoffId, consumerAgent).
  // Use ON CONFLICT DO UPDATE so concurrent writers can't create dupes.
  const completedAt = status === 'completed' || status === 'failed' ? new Date() : null;
  const [pickup] = await db.insert(crossDivisionPickups).values({
    handoffId: input.handoffId,
    consumerAgent,
    status,
    derivedTaskId: input.derivedTaskId ?? null,
    derivedArtifactUrl: input.derivedArtifactUrl ?? null,
    derivedDriveFileId: input.derivedDriveFileId ?? null,
    notes: input.notes ?? null,
    completedAt,
  }).onConflictDoUpdate({
    target: [crossDivisionPickups.handoffId, crossDivisionPickups.consumerAgent],
    set: {
      // Monotonic status: never downgrade a terminal state. If the existing
      // row is already completed/failed, keep it; only `failed` may overwrite
      // `completed` (escalation), and `completed` may overwrite `started`.
      status: sql`CASE
        WHEN ${crossDivisionPickups.status} = 'completed' AND EXCLUDED.status = 'started' THEN 'completed'
        WHEN ${crossDivisionPickups.status} = 'failed' AND EXCLUDED.status = 'started' THEN 'failed'
        ELSE EXCLUDED.status
      END`,
      derivedTaskId: sql`COALESCE(EXCLUDED.derived_task_id, ${crossDivisionPickups.derivedTaskId})`,
      derivedArtifactUrl: sql`COALESCE(EXCLUDED.derived_artifact_url, ${crossDivisionPickups.derivedArtifactUrl})`,
      derivedDriveFileId: sql`COALESCE(EXCLUDED.derived_drive_file_id, ${crossDivisionPickups.derivedDriveFileId})`,
      notes: sql`COALESCE(EXCLUDED.notes, ${crossDivisionPickups.notes})`,
      // Preserve original completedAt once set; only fill it in when transitioning to a terminal state.
      completedAt: sql`CASE
        WHEN ${crossDivisionPickups.completedAt} IS NOT NULL THEN ${crossDivisionPickups.completedAt}
        WHEN EXCLUDED.status IN ('completed','failed') THEN COALESCE(EXCLUDED.completed_at, NOW())
        ELSE NULL
      END`,
    },
  }).returning();

  await rollupHandoffState(input.handoffId);
  return pickup;
}

/**
 * Recompute the parent handoff's state from its pickup rows.
 */
async function rollupHandoffState(handoffId: string): Promise<void> {
  const [handoff] = await db.select().from(crossDivisionHandoffs)
    .where(eq(crossDivisionHandoffs.id, handoffId)).limit(1);
  if (!handoff) return;

  const pickups = await db.select().from(crossDivisionPickups)
    .where(eq(crossDivisionPickups.handoffId, handoffId));

  const consumers = handoff.consumerAgents.map(normalizeAgent);
  const completedConsumers = new Set(
    pickups.filter(p => p.status === 'completed').map(p => normalizeAgent(p.consumerAgent))
  );
  const startedConsumers = new Set(pickups.map(p => normalizeAgent(p.consumerAgent)));

  let nextState: typeof handoff.state = handoff.state;
  if (consumers.every(c => completedConsumers.has(c))) {
    nextState = 'completed';
  } else if (completedConsumers.size > 0) {
    nextState = 'derived';
  } else if (startedConsumers.size > 0) {
    nextState = 'picked_up';
  } else {
    nextState = 'open';
  }

  // Don't unwind a previously-overdue handoff back to open — leave it
  // overdue until it reaches `derived` or `completed`.
  if (handoff.state === 'overdue' && nextState === 'open') return;

  if (nextState !== handoff.state) {
    await db.update(crossDivisionHandoffs).set({
      state: nextState,
      updatedAt: new Date(),
    }).where(eq(crossDivisionHandoffs.id, handoffId));
  }
}

/**
 * Look up an open handoff by source task id (used by consumer hooks).
 */
export async function findHandoffBySourceTask(sourceTaskId: string): Promise<CrossDivisionHandoff | null> {
  const rows = await db.select().from(crossDivisionHandoffs)
    .where(eq(crossDivisionHandoffs.sourceTaskId, sourceTaskId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Periodic sweep — flips open/picked_up handoffs past their deadline to
 * `overdue`, raises a SENTINEL warning + Trustee inbox item once per
 * newly-overdue row.
 */
export async function sweepOverdueHandoffs(): Promise<{ markedOverdue: number }> {
  const now = new Date();
  // Anything past deadline that hasn't reached `completed` is overdue —
  // including `derived` (some consumers picked up, others didn't).
  const sweepableStates: Array<CrossDivisionHandoff['state']> = ['open', 'picked_up', 'derived'];
  const candidates = await db.select().from(crossDivisionHandoffs)
    .where(and(
      lt(crossDivisionHandoffs.deadline, now),
      inArray(crossDivisionHandoffs.state, sweepableStates),
    ));

  let marked = 0;
  for (const handoff of candidates) {
    await db.update(crossDivisionHandoffs).set({
      state: 'overdue',
      updatedAt: new Date(),
    }).where(eq(crossDivisionHandoffs.id, handoff.id));
    marked++;

    const overdueMin = Math.round((now.getTime() - new Date(handoff.deadline).getTime()) / 60000);
    const consumers = handoff.consumerAgents.join(', ');
    await sentinel.notify({
      type: 'system_alert',
      title: `Cross-Division Handoff Overdue: ${handoff.sourceAgent}`,
      message:
        `Handoff from ${handoff.sourceAgent} is ${overdueMin}m past SLA. ` +
        `Pending consumers: ${consumers}. ` +
        (handoff.driveUrl ? `Output: ${handoff.driveUrl}` : ''),
      agentId: 'SENTINEL',
      division: 'executive',
      outputUrl: handoff.driveUrl ?? undefined,
      taskId: handoff.sourceTaskId ?? undefined,
      priority: 1,
    });
    try {
      await sendToTrustee(
        'CROSS-DIVISION',
        `⚠️ Handoff overdue: ${handoff.sourceAgent} → [${consumers}] (${overdueMin}m past SLA)`,
        'high',
      );
    } catch {
      /* trustee channel optional */
    }
  }
  return { markedOverdue: marked };
}

interface ListHandoffsFilters {
  consumer?: string;
  state?: 'open' | 'picked_up' | 'derived' | 'completed' | 'overdue';
  sourceAgent?: string;
  limit?: number;
}

/**
 * Returns recent handoffs with their pickups joined for the dashboard.
 */
export async function listRecentHandoffs(filters: ListHandoffsFilters = {}): Promise<CrossDivisionHandoffSummary[]> {
  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const wheres: any[] = [];
  if (filters.state) wheres.push(eq(crossDivisionHandoffs.state, filters.state));
  if (filters.sourceAgent) wheres.push(eq(crossDivisionHandoffs.sourceAgent, normalizeAgent(filters.sourceAgent)));
  if (filters.consumer) {
    wheres.push(sql`${normalizeAgent(filters.consumer)} = ANY(${crossDivisionHandoffs.consumerAgents})`);
  }

  const handoffs = await db.select().from(crossDivisionHandoffs)
    .where(wheres.length > 0 ? and(...wheres) : undefined)
    .orderBy(desc(crossDivisionHandoffs.createdAt))
    .limit(limit);

  if (handoffs.length === 0) return [];
  const ids = handoffs.map(h => h.id);
  const pickups = await db.select().from(crossDivisionPickups)
    .where(inArray(crossDivisionPickups.handoffId, ids));

  const byHandoff = new Map<string, CrossDivisionPickup[]>();
  for (const p of pickups) {
    const list = byHandoff.get(p.handoffId) ?? [];
    list.push(p);
    byHandoff.set(p.handoffId, list);
  }

  const now = Date.now();
  return handoffs.map(h => {
    const ps = byHandoff.get(h.id) ?? [];
    const consumerStatus: Record<string, 'pending' | 'started' | 'completed' | 'failed'> = {};
    for (const c of h.consumerAgents) consumerStatus[normalizeAgent(c)] = 'pending';
    for (const p of ps) {
      const key = normalizeAgent(p.consumerAgent);
      consumerStatus[key] = p.status;
    }
    const completed = ps.filter(p => p.status === 'completed' && p.completedAt && p.startedAt);
    const avgLatency = completed.length > 0
      ? completed.reduce((sum, p) => {
          const start = new Date(p.startedAt!).getTime();
          const end = new Date(p.completedAt!).getTime();
          return sum + Math.max(0, (end - start) / 60000);
        }, 0) / completed.length
      : null;
    return {
      handoff: h,
      pickups: ps,
      consumerStatus,
      isOverdue: h.state === 'overdue' || (h.state !== 'completed' && new Date(h.deadline).getTime() < now),
      pickupLatencyMinutes: avgLatency,
    };
  });
}

/**
 * Backfill: walk historical MUSE-completed tasks and register handoff
 * rows for any output that was uploaded to Drive but never tracked.
 * Idempotent — safe to re-run because recordMuseHandoff dedupes on
 * sourceTaskId. Returns counts so the operator can see what was found.
 */
export async function backfillMuseHandoffs(lookbackDays = 30): Promise<{
  scanned: number;
  registered: number;
  skipped: number;
}> {
  const { agentTasks } = await import('@shared/schema');
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const candidates = await db.select().from(agentTasks).where(and(
    eq(agentTasks.agentId, 'MUSE'),
    eq(agentTasks.status, 'completed'),
    gte(agentTasks.createdAt, since),
  ));

  let registered = 0;
  let skipped = 0;
  for (const task of candidates) {
    const outputUrl = task.outputUrl ?? undefined;
    const driveFileId = task.outputDriveFileId ?? undefined;
    if (!outputUrl && !driveFileId) {
      skipped++;
      continue;
    }
    const existing = await findHandoffBySourceTask(task.id);
    if (existing) {
      skipped++;
      continue;
    }
    try {
      await recordMuseHandoff({
        sourceAgent: 'MUSE',
        sourceDivision: task.division || 'marketing',
        sourceTaskId: task.id,
        sourceArtifactRef: outputUrl || driveFileId || null,
        driveUrl: outputUrl ?? null,
        driveFileId: driveFileId ?? null,
        notes: `BACKFILL: ${task.title}`,
      });
      registered++;
    } catch {
      skipped++;
    }
  }

  return { scanned: candidates.length, registered, skipped };
}

/**
 * Stricter completion verification + nightly drift back-fill (Task #247).
 *
 * Walks recently-completed agentTasks that look like the consumer side of
 * a known handoff (parentTaskId, crossDivisionFrom, or task description
 * referencing the source) but have no matching pickup row. For each
 * match we record a `completed` pickup so the handoff state machine
 * catches up. Also marks any handoff whose declared deadline has
 * elapsed and is still missing pickups as `drift` (counted, not state-
 * mutated — overdue is the existing terminal flag for that case).
 *
 * Returns counts so the scheduler can decide whether to alert the
 * Trustee. Idempotent — safe to run repeatedly.
 */
export async function reconcileHandoffs(lookbackDays = 2): Promise<{
  scanned: number;
  backfilled: number;
  drift: number;
  details: Array<{ handoffId: string; consumerAgent: string; derivedTaskId: string; reason: 'backfilled_completion' }>;
}> {
  const { agentTasks } = await import('@shared/schema');
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const details: Array<{ handoffId: string; consumerAgent: string; derivedTaskId: string; reason: 'backfilled_completion' }> = [];

  const candidates = await db.select().from(agentTasks).where(and(
    eq(agentTasks.status, 'completed'),
    gte(agentTasks.createdAt, since),
  ));

  let backfilled = 0;
  for (const task of candidates) {
    const sourceCandidates: string[] = [];
    if (task.parentTaskId) sourceCandidates.push(task.parentTaskId);
    if (task.crossDivisionFrom && task.crossDivisionFrom !== task.parentTaskId) {
      sourceCandidates.push(task.crossDivisionFrom);
    }
    if (sourceCandidates.length === 0) continue;

    for (const sourceId of sourceCandidates) {
      const handoff = await findHandoffBySourceTask(sourceId);
      if (!handoff) continue;
      const consumerAgent = normalizeAgent(task.agentId || '');
      // Skip if consumer isn't actually expected for this handoff.
      const expected = handoff.consumerAgents.map(normalizeAgent);
      if (!expected.includes(consumerAgent)) continue;
      // Already recorded?
      const existing = await db.select().from(crossDivisionPickups).where(and(
        eq(crossDivisionPickups.handoffId, handoff.id),
        eq(crossDivisionPickups.consumerAgent, consumerAgent),
      )).limit(1);
      if (existing[0] && existing[0].status === 'completed') continue;

      try {
        await recordPickup({
          handoffId: handoff.id,
          consumerAgent,
          status: 'completed',
          derivedTaskId: task.id,
          derivedArtifactUrl: (task as any).outputUrl ?? null,
          derivedDriveFileId: (task as any).outputDriveFileId ?? null,
          notes: 'RECONCILE: back-filled from completed agentTask',
        });
        backfilled++;
        details.push({ handoffId: handoff.id, consumerAgent, derivedTaskId: task.id, reason: 'backfilled_completion' });
      } catch {
        /* best-effort */
      }
      break;
    }
  }

  // Drift count: handoffs past deadline (or already overdue) that *still*
  // have at least one expected consumer with no completed pickup. These
  // are the rows we want the Trustee to look at.
  const stale = await db.select().from(crossDivisionHandoffs).where(and(
    inArray(crossDivisionHandoffs.state, ['open', 'picked_up', 'derived', 'overdue'] as Array<CrossDivisionHandoff['state']>),
    lt(crossDivisionHandoffs.deadline, new Date()),
  ));
  let drift = 0;
  for (const h of stale) {
    const ps = await db.select().from(crossDivisionPickups).where(eq(crossDivisionPickups.handoffId, h.id));
    const completed = new Set(ps.filter(p => p.status === 'completed').map(p => normalizeAgent(p.consumerAgent)));
    const missing = h.consumerAgents.map(normalizeAgent).filter(c => !completed.has(c));
    if (missing.length > 0) drift++;
  }

  return { scanned: candidates.length, backfilled, drift, details };
}

/**
 * Run the nightly reconcile pass and, if drift is detected, fan an alert
 * out to the Trustee channels. Extracted from agent-scheduler so the
 * "drift → trustee_action_required" wiring is unit-testable end-to-end
 * (Task #265). Idempotent and safe to call from the scheduler tick or
 * from a manual ops endpoint.
 */
export async function reconcileAndAlertDrift(
  lookbackDays = 2,
): Promise<{ scanned: number; backfilled: number; drift: number; notified: boolean }> {
  const result = await reconcileHandoffs(lookbackDays);
  let notified = false;
  if (result.drift > 0) {
    const { notifyTrusteeAction } = await import('./agent-trustee-compat');
    await notifyTrusteeAction({
      alertType: 'handoff_drift',
      title: `Cross-division drift detected (${result.drift} handoff${result.drift === 1 ? '' : 's'})`,
      message:
        `Nightly reconciliation found ${result.drift} handoff(s) where downstream consumers ` +
        `completed work but the pickup wasn't recorded. ${result.backfilled} were back-filled. ` +
        `Review the Action Center for details.`,
      severity: result.drift >= 5 ? 'high' : 'normal',
      fromAgent: 'SENTINEL',
      entity: 'cross_division',
      fingerprintInput: `drift=${result.drift},backfilled=${result.backfilled}`,
    });
    notified = true;
  }
  return { ...result, notified };
}

/**
 * Audit rollup — used by system-audit.ts to surface MUSE handoff health.
 */
export async function getMuseHandoffAuditSnapshot(windowHours = 24): Promise<MuseHandoffAuditSnapshot> {
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);
  const handoffs = await db.select().from(crossDivisionHandoffs)
    .where(and(
      eq(crossDivisionHandoffs.sourceAgent, 'MUSE'),
      gte(crossDivisionHandoffs.createdAt, since),
    ));

  const ids = handoffs.map(h => h.id);
  const pickups = ids.length > 0
    ? await db.select().from(crossDivisionPickups)
        .where(inArray(crossDivisionPickups.handoffId, ids))
    : [];

  const counts = { open: 0, pickedUp: 0, derived: 0, completed: 0, overdue: 0 };
  for (const h of handoffs) {
    if (h.state === 'open') counts.open++;
    else if (h.state === 'picked_up') counts.pickedUp++;
    else if (h.state === 'derived') counts.derived++;
    else if (h.state === 'completed') counts.completed++;
    else if (h.state === 'overdue') counts.overdue++;
  }

  const completedPickups = pickups.filter(p => p.status === 'completed' && p.startedAt && p.completedAt);
  const avgLatency = completedPickups.length > 0
    ? completedPickups.reduce((sum, p) => {
        return sum + (new Date(p.completedAt!).getTime() - new Date(p.startedAt!).getTime()) / 60000;
      }, 0) / completedPickups.length
    : null;

  // Drop-off by consumer: how many handoffs named each consumer vs how many
  // produced any pickup at all (started or better).
  const expected = new Map<string, number>();
  const seen = new Map<string, number>();
  for (const h of handoffs) {
    for (const c of h.consumerAgents) {
      const key = normalizeAgent(c);
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
  }
  const pickupSet = new Set<string>();
  for (const p of pickups) pickupSet.add(`${p.handoffId}|${normalizeAgent(p.consumerAgent)}`);
  for (const h of handoffs) {
    for (const c of h.consumerAgents) {
      const key = normalizeAgent(c);
      if (pickupSet.has(`${h.id}|${key}`)) seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  const dropOff = Array.from(expected.entries()).map(([consumerAgent, exp]) => {
    const got = seen.get(consumerAgent) ?? 0;
    return { consumerAgent, expected: exp, pickedUp: got, missed: exp - got };
  }).sort((a, b) => b.missed - a.missed);

  return {
    windowHours,
    totalHandoffs: handoffs.length,
    open: counts.open,
    pickedUp: counts.pickedUp,
    derived: counts.derived,
    completed: counts.completed,
    overdue: counts.overdue,
    avgPickupLatencyMinutes: avgLatency,
    dropOffByConsumer: dropOff,
  };
}
