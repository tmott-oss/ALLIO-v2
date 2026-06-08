import { createHash } from 'crypto';
import { db } from '../db';
import {
  agentTasks,
  implementedOutputs,
  implementationQueue,
  systemAuditRuns,
  sentinelNotifications,
  type SystemAuditRun,
  type InsertSystemAuditRun,
  type SystemAuditSummary,
} from '@shared/schema';
import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { sendToTrustee } from './agent-trustee-compat';
import { checkPlaywrightCircuit, PLAYWRIGHT_CANONICAL } from './playwright-circuit-breaker';
// Phase 4: the legacy `auto-implementer` module was deleted in the
// OPENCLAW + HERMES runtime cutover. OPENCLAW now owns implementation
// scheduling on the VPS; the system audit no longer reports a
// dashboard snapshot for an in-process implementer. The shim below
// preserves the audit shape so callers don't have to branch.
type LastImplementerSummary = {
  startedAt: number | null;
  completedAt: number | null;
  totalScanned: number;
  duplicatesTrashed: number;
  filesDeployed: number;
  filesPendingReview: number;
  filesFailed: number;
  filesIgnored: number;
  crossAgentRouted: number;
  tasksCompleted: number;
  tasksFailed: number;
  healthCheckPassed: boolean;
  healthCheckIssues: string[];
} | null;
const autoImplementer = {
  getLastSummary(): LastImplementerSummary { return null; },
  isCurrentlyProcessing(): boolean { return false; },
  async runRetroactiveProcessing(): Promise<void> { /* removed in Phase 4 */ },
};
import { getMuseHandoffAuditSnapshot } from './cross-division-handoff';
import { computeCrossDivisionHealth, topCrossDivisionFindings } from './cross-division-metrics';
import { getStaleThresholdMs } from './audit-config';
import { log } from '../index';

const STALE_IN_PROGRESS_MS = 2 * 60 * 60 * 1000; // 2h
// Stale-implementable threshold is now configurable (see audit-config.ts).
// Default: 24h. Trustees can tune this from the dashboard.

function hoursBetween(a: Date, b: Date): number {
  return Math.round(((a.getTime() - b.getTime()) / 3600000) * 10) / 10;
}

function computeSignature(parts: {
  staleImplementableIds: string[];
}): string {
  // Dedupe key matches the paging trigger exactly: paging fires on stale
  // implementables (>24h), so the dedupe fingerprint is the identity of
  // that backlog only. Other signals (open circuits, stuck-in-progress,
  // failed/needs_retry) are surfaced in summaries and the dashboard but
  // must not influence the paging dedupe.
  const payload = JSON.stringify({
    s: [...parts.staleImplementableIds].sort(),
  });
  return createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

async function collectSummary(trigger: 'scheduled' | 'manual'): Promise<SystemAuditSummary> {
  const now = new Date();
  const staleInProgressCutoff = new Date(now.getTime() - STALE_IN_PROGRESS_MS);
  const staleThresholdMs = await getStaleThresholdMs();
  const staleImplCutoff = new Date(now.getTime() - staleThresholdMs);
  const staleThresholdHours = Math.round((staleThresholdMs / 3600000) * 10) / 10;

  // 1) Completed agent tasks with an outputUrl
  const completed = await db.select({
    id: agentTasks.id,
    agentId: agentTasks.agentId,
    title: agentTasks.title,
    outputUrl: agentTasks.outputUrl,
    outputDriveFileId: agentTasks.outputDriveFileId,
    completedAt: agentTasks.completedAt,
  })
    .from(agentTasks)
    .where(and(
      eq(agentTasks.status, 'completed'),
      isNotNull(agentTasks.outputUrl),
    ));

  // 2) Stale implementable: completed >24h ago, no implemented_outputs row for the drive file
  const staleCandidates = completed.filter(t =>
    t.completedAt && new Date(t.completedAt) < staleImplCutoff
  );

  const driveFileIds = staleCandidates
    .map(t => t.outputDriveFileId)
    .filter((id): id is string => !!id);

  let implementedSet = new Set<string>();
  if (driveFileIds.length > 0) {
    const rows = await db.select({ driveFileId: implementedOutputs.driveFileId })
      .from(implementedOutputs)
      .where(sql`${implementedOutputs.driveFileId} = ANY(${driveFileIds})`);
    implementedSet = new Set(rows.map(r => r.driveFileId));
  }

  const staleImplementable = staleCandidates
    .filter(t => !t.outputDriveFileId || !implementedSet.has(t.outputDriveFileId))
    .map(t => ({
      taskId: t.id,
      agentId: t.agentId,
      title: t.title,
      outputUrl: t.outputUrl,
      completedAt: t.completedAt ? new Date(t.completedAt).toISOString() : null,
      ageHours: t.completedAt ? hoursBetween(now, new Date(t.completedAt)) : 0,
    }))
    .sort((a, b) => b.ageHours - a.ageHours)
    .slice(0, 50);

  // 3) Implementation queue counts
  const queueRows = await db.select({
    status: implementationQueue.status,
    count: sql<number>`count(*)::int`,
  })
    .from(implementationQueue)
    .groupBy(implementationQueue.status);

  const byStatus: Record<string, number> = {};
  let queueTotal = 0;
  for (const r of queueRows) {
    byStatus[r.status as string] = Number(r.count);
    queueTotal += Number(r.count);
  }

  // 4) Stale in_progress (>2h)
  const stuck = await db.select({
    id: agentTasks.id,
    agentId: agentTasks.agentId,
    title: agentTasks.title,
    updatedAt: agentTasks.updatedAt,
  })
    .from(agentTasks)
    .where(and(
      eq(agentTasks.status, 'in_progress'),
      lt(agentTasks.updatedAt, staleInProgressCutoff),
    ));

  const staleInProgress = stuck.map(t => ({
    taskId: t.id,
    agentId: t.agentId,
    title: t.title,
    updatedAt: t.updatedAt ? new Date(t.updatedAt).toISOString() : null,
    ageHours: t.updatedAt ? hoursBetween(now, new Date(t.updatedAt)) : 0,
  })).sort((a, b) => b.ageHours - a.ageHours).slice(0, 50);

  // 5) Failed / needs_retry
  const failedRows = await db.select({ count: sql<number>`count(*)::int` })
    .from(agentTasks)
    .where(sql`${agentTasks.status} IN ('failed','needs_retry')`);
  const failedNeedingRetry = Number(failedRows[0]?.count || 0);

  // 6) Playwright circuit health
  const playwrightCircuits: SystemAuditSummary['playwrightCircuits'] = [];
  for (const agent of Object.values(PLAYWRIGHT_CANONICAL)) {
    try {
      const state = await checkPlaywrightCircuit(agent);
      playwrightCircuits.push({
        agent,
        state: state.open ? 'open' : 'closed',
        reason: state.reason,
        cooldownEndsAt: state.pausedUntil ? new Date(state.pausedUntil).toISOString() : undefined,
      });
    } catch {
      // ignore individual breaker errors
    }
  }

  // 7) Reuse the auto-implementer's last pipeline-run summary so the audit
  //    reflects what the implementer actually did rather than re-deriving it.
  const lastImplementerSummary = autoImplementer.getLastSummary();
  const autoImplementerSnapshot: SystemAuditSummary['autoImplementer'] = {
    isProcessing: autoImplementer.isCurrentlyProcessing(),
    lastSummary: lastImplementerSummary
      ? {
          startedAt: lastImplementerSummary.startedAt
            ? new Date(lastImplementerSummary.startedAt).toISOString()
            : null,
          completedAt: lastImplementerSummary.completedAt
            ? new Date(lastImplementerSummary.completedAt).toISOString()
            : null,
          totalScanned: lastImplementerSummary.totalScanned,
          duplicatesTrashed: lastImplementerSummary.duplicatesTrashed,
          filesDeployed: lastImplementerSummary.filesDeployed,
          filesPendingReview: lastImplementerSummary.filesPendingReview,
          filesFailed: lastImplementerSummary.filesFailed,
          filesIgnored: lastImplementerSummary.filesIgnored,
          crossAgentRouted: lastImplementerSummary.crossAgentRouted,
          tasksCompleted: lastImplementerSummary.tasksCompleted,
          tasksFailed: lastImplementerSummary.tasksFailed,
          healthCheckPassed: lastImplementerSummary.healthCheckPassed,
          healthCheckIssues: lastImplementerSummary.healthCheckIssues,
        }
      : null,
  };

  // 8) MUSE handoff health (cross-division pickup tracking)
  let museHandoffs: SystemAuditSummary['museHandoffs'] = undefined;
  try {
    museHandoffs = await getMuseHandoffAuditSnapshot(24);
  } catch (err: any) {
    log(`[SYSTEM-AUDIT] MUSE handoff snapshot failed: ${err?.message ?? err}`, 'system-audit');
  }

  // 9) Cross-Division Health top-3 findings + open Trustee upgrade proposals count
  let crossDivisionHealth: SystemAuditSummary['crossDivisionHealth'] = undefined;
  try {
    const snap = await computeCrossDivisionHealth(7);
    let proposedUpgradesCount = 0;
    try {
      const { countOpenProposals } = await import('./model-evaluator');
      proposedUpgradesCount = await countOpenProposals();
    } catch (e) { /* model-evaluator optional */ }
    crossDivisionHealth = { windowDays: snap.windowDays, proposedUpgradesCount, topFindings: topCrossDivisionFindings(snap) };
  } catch (err: any) {
    log(`[SYSTEM-AUDIT] cross-division health snapshot failed: ${err?.message ?? err}`, 'system-audit');
  }

  const signature = computeSignature({
    staleImplementableIds: staleImplementable.map(s => s.taskId),
  });

  return {
    ranAt: now.toISOString(),
    trigger,
    completedWithOutput: completed.length,
    staleImplementable,
    implementationQueue: { total: queueTotal, byStatus },
    staleInProgress,
    failedNeedingRetry,
    playwrightCircuits,
    autoImplementer: autoImplementerSnapshot,
    museHandoffs,
    crossDivisionHealth,
    signature,
    alerted: false,
    staleThresholdHours,
  };
}

const SIG_TAG = (sig: string) => `[sig:${sig}]`;

async function lastAlertSignature(): Promise<string | null> {
  const recent = await db.select({ title: sentinelNotifications.title })
    .from(sentinelNotifications)
    .where(and(
      eq(sentinelNotifications.type, 'system_alert'),
      sql`${sentinelNotifications.title} LIKE 'System Audit Alert %'`,
    ))
    .orderBy(desc(sentinelNotifications.createdAt))
    .limit(1);
  if (recent.length === 0) return null;
  const m = /\[sig:([a-f0-9]+)\]/.exec(recent[0].title);
  return m ? m[1] : null;
}

async function writeRunSummaryNotification(summary: SystemAuditSummary): Promise<void> {
  const openCircuits = summary.playwrightCircuits.filter(c => c.state === 'open').length;
  const title = `System Audit Summary ${SIG_TAG(summary.signature)}`;
  const cdh = summary.crossDivisionHealth;
  const findings = cdh?.topFindings ?? [];
  const integrityFindings = findings.filter(f => f.issue === 'integrity_violations');
  const message = [
    `Trigger: ${summary.trigger}`,
    `Completed outputs: ${summary.completedWithOutput}`,
    `Stale (>${summary.staleThresholdHours ?? 24}h) implementable: ${summary.staleImplementable.length}`,
    `Stuck in_progress (>2h): ${summary.staleInProgress.length}`,
    `Failed/needs_retry: ${summary.failedNeedingRetry}`,
    `Open Playwright circuits: ${openCircuits}`,
    `Implementation queue total: ${summary.implementationQueue.total}`,
    `Open model upgrade proposals: ${cdh?.proposedUpgradesCount ?? 0}`,
    cdh
      ? `Cross-Division Health: ${findings.length} finding(s) (window ${cdh.windowDays}d)`
      : 'Cross-Division Health: not available',
    ...findings.slice(0, 8).map(f => `  • ${f.division} [${f.issue}]: ${f.detail}`),
    ...(integrityFindings.length ? [`Integrity-violation divisions: ${integrityFindings.map(f => f.division).join(', ')}`] : []),
  ].join('\n');

  try {
    await db.insert(sentinelNotifications).values({
      type: 'system_alert',
      title,
      message,
      agentId: 'SENTINEL',
      division: 'engineering',
      priority: 3, // informational
    });
  } catch (err: any) {
    log(`[SYSTEM-AUDIT] Failed to write summary notification: ${err?.message ?? err}`, 'system-audit');
  }
}

async function raiseAlerts(summary: SystemAuditSummary): Promise<{ alerted: boolean; reason?: string }> {
  const stale = summary.staleImplementable.length;

  // Per spec: Trustee/SENTINEL paging is reserved for stale implementable
  // outputs (>24h). Other signals (open circuits, stuck in_progress,
  // failed/needs_retry) are surfaced in the per-run summary notification
  // and dashboard, but do not page.
  if (stale === 0) {
    return { alerted: false, reason: 'no-stale-implementables' };
  }

  // Signature-based dedupe: only re-page when the stale implementable
  // backlog fingerprint changes.
  const lastSig = await lastAlertSignature();
  if (lastSig === summary.signature) {
    return { alerted: false, reason: 'deduped-same-signature' };
  }

  const lines: string[] = [
    `${stale} completed output(s) have been waiting >${summary.staleThresholdHours ?? 24}h to be implemented.`,
  ];
  for (const item of summary.staleImplementable.slice(0, 5)) {
    lines.push(`  • [${item.agentId}] ${item.title} (${item.ageHours}h old)`);
  }

  const message = lines.join('\n');
  const title = `System Audit Alert ${SIG_TAG(summary.signature)}: ${stale} stale implementable`;

  try {
    await db.insert(sentinelNotifications).values({
      type: 'system_alert',
      title,
      message,
      agentId: 'SENTINEL',
      division: 'engineering',
      priority: 1,
    });
  } catch (err: any) {
    log(`[SYSTEM-AUDIT] Failed to write SENTINEL alert: ${err?.message ?? err}`, 'system-audit');
  }

  try {
    await sendToTrustee('SYSTEM-AUDIT', `🛰️ System Audit alert\n${message}`, 'high');
  } catch (err: any) {
    log(`[SYSTEM-AUDIT] Failed to push Trustee message: ${err?.message ?? err}`, 'system-audit');
  }

  return { alerted: true };
}

export async function runSystemAudit(trigger: 'scheduled' | 'manual' = 'scheduled'): Promise<SystemAuditRun> {
  log(`[SYSTEM-AUDIT] Starting ${trigger} audit run`, 'system-audit');

  // Reuse the auto-implementer pipeline as an input source. We trigger
  // runRetroactiveProcessing non-blocking — it self-guards against
  // concurrent invocations (this.isProcessing) and persists its
  // PipelineRunSummary, which collectSummary() snapshots into the audit.
  if (!autoImplementer.isCurrentlyProcessing()) {
    autoImplementer.runRetroactiveProcessing().catch((err: any) => {
      log(`[SYSTEM-AUDIT] auto-implementer kickoff failed: ${err?.message ?? err}`, 'system-audit');
    });
  }

  const summary = await collectSummary(trigger);

  // Always write a per-run summary notification (informational), then layer
  // an alert on top only when actionable + dedupe signature differs.
  await writeRunSummaryNotification(summary);

  const alertResult = await raiseAlerts(summary);
  summary.alerted = alertResult.alerted;
  if (alertResult.reason) summary.alertReason = alertResult.reason;

  const blockerCount =
    summary.playwrightCircuits.filter(c => c.state === 'open').length +
    summary.failedNeedingRetry;

  const insertValues: InsertSystemAuditRun = {
    ranAt: new Date(summary.ranAt),
    trigger,
    summary,
    alertedCount: alertResult.alerted ? 1 : 0,
    implementableCount: summary.completedWithOutput,
    staleCount: summary.staleImplementable.length,
    blockerCount,
  };
  const [run] = await db.insert(systemAuditRuns).values(insertValues).returning();

  log(
    `[SYSTEM-AUDIT] Done — completedWithOutput=${summary.completedWithOutput} staleImplementable=${summary.staleImplementable.length} ` +
    `staleInProgress=${summary.staleInProgress.length} queue=${summary.implementationQueue.total} ` +
    `failed/retry=${summary.failedNeedingRetry} circuitsOpen=${summary.playwrightCircuits.filter(c => c.state === 'open').length} ` +
    `sig=${summary.signature} alerted=${alertResult.alerted}${alertResult.reason ? ` (${alertResult.reason})` : ''}`,
    'system-audit',
  );

  return run;
}

export async function getLatestSystemAuditRun(): Promise<SystemAuditRun | null> {
  const rows = await db.select().from(systemAuditRuns)
    .orderBy(desc(systemAuditRuns.ranAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function listSystemAuditRuns(limit = 20): Promise<SystemAuditRun[]> {
  return db.select().from(systemAuditRuns)
    .orderBy(desc(systemAuditRuns.ranAt))
    .limit(Math.min(Math.max(limit, 1), 100));
}
