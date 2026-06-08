import { db } from '../db';
import {
  agentTasks,
  agentRegistry,
  crossDivisionHandoffs,
  crossDivisionPickups,
  crossDivisionHealthSnapshots,
  crossDivisionIntegrityReports,
  sentinelNotifications,
  type CrossDivisionHealthSnapshot,
  type CrossDivisionIntegrityReport,
} from '@shared/schema';
import { and, gte, sql, desc, eq, isNotNull, inArray, lt } from 'drizzle-orm';
import { log } from '../index';
import { reconcileHandoffs } from './cross-division-handoff';

const DIVISIONS = ['executive', 'marketing', 'financial', 'legal', 'engineering', 'science', 'support'] as const;

/**
 * Compute per-division cross-flow metrics over the past N days.
 * Inbound  = handoffs / agent_tasks where this division is the consumer / cross_division_to
 * Outbound = handoffs / agent_tasks where this division is the source  / cross_division_from
 * Isolation score = combined inbound+outbound saturation, 0-100.
 * Flagged when zero in/out activity over the window.
 */
export async function computeCrossDivisionHealth(windowDays = 7): Promise<CrossDivisionHealthSnapshot> {
  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

  // Build agentId -> division map (consumer agents on handoffs are agentIds)
  const registry = await db
    .select({ agentId: agentRegistry.agentId, division: agentRegistry.division })
    .from(agentRegistry);
  const agentDivision = new Map<string, string>();
  for (const r of registry) agentDivision.set(r.agentId.toUpperCase(), r.division);

  // 1) Outbound handoffs by source division
  const outboundRows = await db
    .select({
      sourceDivision: crossDivisionHandoffs.sourceDivision,
      count: sql<number>`count(*)::int`,
    })
    .from(crossDivisionHandoffs)
    .where(gte(crossDivisionHandoffs.createdAt, since))
    .groupBy(crossDivisionHandoffs.sourceDivision);

  const outboundByDivision: Record<string, number> = {};
  for (const r of outboundRows) outboundByDivision[r.sourceDivision] = Number(r.count);

  // 2) Inbound: pickups joined to handoffs (count by consumer agent's division)
  const pickupRows = await db
    .select({
      consumerAgent: crossDivisionPickups.consumerAgent,
      startedAt: crossDivisionPickups.startedAt,
      completedAt: crossDivisionPickups.completedAt,
    })
    .from(crossDivisionPickups)
    .where(gte(crossDivisionPickups.startedAt, since));

  const inboundByDivision: Record<string, number> = {};
  const latencyByDivision: Record<string, number[]> = {};
  for (const p of pickupRows) {
    const div = agentDivision.get(p.consumerAgent.toUpperCase());
    if (!div) continue;
    inboundByDivision[div] = (inboundByDivision[div] ?? 0) + 1;
    if (p.startedAt && p.completedAt) {
      const minutes = (new Date(p.completedAt).getTime() - new Date(p.startedAt).getTime()) / 60000;
      (latencyByDivision[div] ??= []).push(minutes);
    }
  }

  // 3) Also fold in agent_tasks.crossDivisionFrom/To over same window
  const taskFromRows = await db
    .select({
      from: agentTasks.crossDivisionFrom,
      count: sql<number>`count(*)::int`,
    })
    .from(agentTasks)
    .where(and(gte(agentTasks.createdAt, since), isNotNull(agentTasks.crossDivisionFrom)))
    .groupBy(agentTasks.crossDivisionFrom);
  for (const r of taskFromRows) {
    if (!r.from) continue;
    outboundByDivision[r.from] = (outboundByDivision[r.from] ?? 0) + Number(r.count);
  }

  const taskToRows = await db
    .select({
      to: agentTasks.crossDivisionTo,
      count: sql<number>`count(*)::int`,
    })
    .from(agentTasks)
    .where(and(gte(agentTasks.createdAt, since), isNotNull(agentTasks.crossDivisionTo)))
    .groupBy(agentTasks.crossDivisionTo);
  for (const r of taskToRows) {
    if (!r.to) continue;
    inboundByDivision[r.to] = (inboundByDivision[r.to] ?? 0) + Number(r.count);
  }

  // 4) Completed task counts per division
  const completedRows = await db
    .select({
      division: agentTasks.division,
      count: sql<number>`count(*)::int`,
    })
    .from(agentTasks)
    .where(and(gte(agentTasks.completedAt, since), eq(agentTasks.status, 'completed')))
    .groupBy(agentTasks.division);
  const completedByDivision: Record<string, number> = {};
  for (const r of completedRows) completedByDivision[r.division] = Number(r.count);

  // 4b) Integrity-mandate violations per division: failed/blocked tasks in window.
  // These are PMA cross-division integrity breaches (work that didn't make it through).
  const violationRows = await db
    .select({
      division: agentTasks.division,
      count: sql<number>`count(*)::int`,
    })
    .from(agentTasks)
    .where(and(
      gte(agentTasks.createdAt, since),
      inArray(agentTasks.status, ['failed', 'blocked']),
    ))
    .groupBy(agentTasks.division);
  const violationsByDivision: Record<string, number> = {};
  for (const r of violationRows) violationsByDivision[r.division] = Number(r.count);

  // 5) Build snapshot
  // Isolation score (per spec): LOWER = healthier flow, HIGHER = more isolated.
  // 0 = top traffic share in the network; 100 = no traffic at all.
  const totals = DIVISIONS.map(d => (inboundByDivision[d] ?? 0) + (outboundByDivision[d] ?? 0));
  const maxTotal = Math.max(1, ...totals);

  const divisions = DIVISIONS.map(d => {
    const inbound = inboundByDivision[d] ?? 0;
    const outbound = outboundByDivision[d] ?? 0;
    const total = inbound + outbound;
    const trafficShare = total / maxTotal; // 0..1
    const isolationScore = Math.round((1 - trafficShare) * 100);
    const lat = latencyByDivision[d] ?? [];
    const avgLat = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null;
    const violations = violationsByDivision[d] ?? 0;

    let flagged = false;
    let flagReason: string | undefined;
    if (inbound === 0 && outbound === 0) {
      flagged = true;
      flagReason = `No cross-division traffic in ${windowDays} days — division is isolated.`;
    } else if (inbound === 0) {
      flagged = true;
      flagReason = `No inbound handoffs in ${windowDays} days — peers aren't routing work here.`;
    } else if (outbound === 0) {
      flagged = true;
      flagReason = `No outbound handoffs in ${windowDays} days — division isn't shipping work to peers.`;
    } else if (violations >= 5) {
      flagged = true;
      flagReason = `${violations} integrity-mandate violations (failed/blocked tasks) in ${windowDays} days.`;
    } else if (avgLat !== null && avgLat > 720) {
      flagged = true;
      flagReason = `Pickup latency averaging ${avgLat}m exceeds 12h SLA target.`;
    }

    return {
      division: d,
      inboundHandoffs: inbound,
      outboundHandoffs: outbound,
      completedTasks: completedByDivision[d] ?? 0,
      integrityViolations: violations,
      avgPickupLatencyMinutes: avgLat,
      isolationScore,
      flagged,
      flagReason,
    };
  });

  return {
    windowDays,
    generatedAt: new Date().toISOString(),
    divisions,
  };
}

export async function persistCrossDivisionHealth(windowDays = 7) {
  const snapshot = await computeCrossDivisionHealth(windowDays);
  const flagged = snapshot.divisions.filter(d => d.flagged);
  await db.insert(crossDivisionHealthSnapshots).values({
    windowDays,
    snapshot,
    flaggedCount: flagged.length,
  });
  log(`[CROSS-DIV-HEALTH] Snapshot persisted (${flagged.length} flagged divisions)`, 'cross-division-metrics');

  // Trustee inbox escalation: red-flagged divisions surface as PMA notifications.
  // Deduped per (division, reason) for last 6h via title pattern check.
  if (flagged.length > 0) {
    const sinceWindow = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const recent = await db
      .select({ title: sentinelNotifications.title })
      .from(sentinelNotifications)
      .where(and(
        eq(sentinelNotifications.type, 'system_alert'),
        gte(sentinelNotifications.createdAt, sinceWindow),
        sql`${sentinelNotifications.title} LIKE 'Cross-Division Integrity Flag —%'`,
      ));
    const recentTitles = new Set(recent.map(r => r.title));
    for (const d of flagged) {
      const title = `Cross-Division Integrity Flag — ${d.division}`;
      if (recentTitles.has(title)) continue;
      await db.insert(sentinelNotifications).values({
        type: 'system_alert',
        title,
        message: `${d.flagReason ?? 'Division flagged'} | inbound=${d.inboundHandoffs} outbound=${d.outboundHandoffs} integrityViolations=${d.integrityViolations} isolationScore=${d.isolationScore} (lower=healthier).`,
        agentId: 'SENTINEL',
        division: d.division,
        priority: 3,
      });
    }
  }
  return snapshot;
}

export async function getLatestCrossDivisionHealth(): Promise<CrossDivisionHealthSnapshot | null> {
  const [row] = await db
    .select()
    .from(crossDivisionHealthSnapshots)
    .orderBy(desc(crossDivisionHealthSnapshots.createdAt))
    .limit(1);
  return row?.snapshot ?? null;
}

/** Top-3 cross-division findings — used by system-audit for the daily summary. */
export function topCrossDivisionFindings(snapshot: CrossDivisionHealthSnapshot) {
  return snapshot.divisions
    .filter(d => d.flagged)
    .map(d => {
      let issue: 'isolated' | 'no_inbound' | 'no_outbound' | 'high_latency' | 'integrity_violations' = 'isolated';
      if (d.inboundHandoffs === 0 && d.outboundHandoffs === 0) issue = 'isolated';
      else if (d.integrityViolations >= 5) issue = 'integrity_violations';
      else if (d.inboundHandoffs === 0) issue = 'no_inbound';
      else if (d.outboundHandoffs === 0) issue = 'no_outbound';
      else issue = 'high_latency';
      return {
        division: d.division,
        issue,
        detail: d.flagReason ?? '',
      };
    })
    .slice(0, 3);
}

/**
 * Weekly cross-division integrity report (Task #247). Runs reconciliation
 * first so the numbers reflect the freshest picture, aggregates handoff
 * state distribution + drift over the window, and persists a row keyed
 * by ISO week so re-runs in the same week are idempotent.
 */
function isoWeekKey(d: Date = new Date()): string {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export async function generateCrossDivisionIntegrityReport(windowDays = 7): Promise<CrossDivisionIntegrityReport | null> {
  const weekKey = isoWeekKey();
  // If the row for this week already exists, return it (idempotent).
  const [existing] = await db.select().from(crossDivisionIntegrityReports)
    .where(eq(crossDivisionIntegrityReports.weekKey, weekKey)).limit(1);
  if (existing) return existing;

  // Refresh the picture before reporting.
  const recon = await reconcileHandoffs(Math.min(windowDays, 7));

  const since = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const handoffs = await db.select().from(crossDivisionHandoffs)
    .where(gte(crossDivisionHandoffs.createdAt, since));
  const totalHandoffs = handoffs.length;
  let completed = 0, overdue = 0;
  const bySource: Record<string, number> = {};
  for (const h of handoffs) {
    if (h.state === 'completed') completed++;
    if (h.state === 'overdue') overdue++;
    bySource[h.sourceAgent] = (bySource[h.sourceAgent] ?? 0) + 1;
  }

  const summaryMarkdown =
    `# Weekly Cross-Division Integrity Report — ${weekKey}\n\n` +
    `Window: ${windowDays}d\n\n` +
    `- **Total handoffs:** ${totalHandoffs}\n` +
    `- **Completed:** ${completed}\n` +
    `- **Overdue:** ${overdue}\n` +
    `- **Drift detected:** ${recon.drift}\n` +
    `- **Back-filled:** ${recon.backfilled}\n\n` +
    `## By source agent\n` +
    Object.entries(bySource).map(([k, v]) => `- ${k}: ${v}`).join('\n');

  const [row] = await db.insert(crossDivisionIntegrityReports).values({
    weekKey,
    windowDays,
    totalHandoffs,
    completedHandoffs: completed,
    overdueHandoffs: overdue,
    driftDetected: recon.drift,
    payload: { reconcile: recon, bySource },
    summaryMarkdown,
  }).onConflictDoNothing().returning();

  if (row) return row;
  const [after] = await db.select().from(crossDivisionIntegrityReports)
    .where(eq(crossDivisionIntegrityReports.weekKey, weekKey)).limit(1);
  return after ?? null;
}

export async function listIntegrityReports(limit = 20): Promise<CrossDivisionIntegrityReport[]> {
  return db.select().from(crossDivisionIntegrityReports)
    .orderBy(desc(crossDivisionIntegrityReports.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}
