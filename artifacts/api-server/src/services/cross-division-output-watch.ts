/**
 * Cross-Division Output Pickup Gap Watcher
 *
 * Detects agents that have completed `agent_tasks` rows but produced ZERO
 * matching rows in `implemented_outputs` over the watch window. This catches
 * the silent "agent says it's done but never wrote a Drive file" failure
 * mode that was burying ~268 lifetime tasks before this watcher existed.
 *
 * Pages the Trustee through `notifyTrusteeAction` (which sits on
 * sentinel-alert-dedupe + telegram/whatsapp fan-out) so flapping doesn't
 * spam.
 */

import { db } from '../db';
import { agentTasks, implementedOutputs } from '@shared/schema';
import { and, eq, gte, sql } from 'drizzle-orm';
import { notifyTrusteeAction } from './agent-trustee-compat';

function log(message: string, source = 'cross-division-output-watch') {
  const ts = new Date().toLocaleTimeString('en-US', { hour12: false });
  console.log(`${ts} [${source}] ${message}`);
}

const WINDOW_HOURS = 24;
const MIN_COMPLETED_TO_ALERT = 5;
const COOLDOWN_SECONDS = 6 * 3600;
let lastRunAt = 0;
let inFlight = false;
const MIN_INTERVAL_MS = 30 * 60 * 1000;

export async function runCrossDivisionPickupWatch(opts: { force?: boolean } = {}): Promise<{
    ranAt: Date;
    skipped?: string;
    gaps: Array<{ agentId: string; division: string | null; completed: number; outputs: number }>;
    paged: number;
}> {
    const now = Date.now();
    if (inFlight) {
        return { ranAt: new Date(now), skipped: 'in_flight', gaps: [], paged: 0 };
    }
    if (!opts.force && now - lastRunAt < MIN_INTERVAL_MS) {
        return { ranAt: new Date(now), skipped: 'throttled', gaps: [], paged: 0 };
    }
    inFlight = true;
    lastRunAt = now;
    try {

    const cutoff = new Date(now - WINDOW_HOURS * 3600 * 1000);

    const completedRows = await db
        .select({
            agentId: agentTasks.agentId,
            division: agentTasks.division,
            completed: sql<number>`COUNT(*)::int`,
        })
        .from(agentTasks)
        .where(and(eq(agentTasks.status, 'completed'), gte(agentTasks.updatedAt, cutoff)))
        .groupBy(agentTasks.agentId, agentTasks.division);

    const outputRows = await db
        .select({
            agentId: implementedOutputs.agentId,
            outputs: sql<number>`COUNT(*)::int`,
        })
        .from(implementedOutputs)
        .where(gte(implementedOutputs.createdAt, cutoff))
        .groupBy(implementedOutputs.agentId);

    const outputByAgent = new Map<string, number>();
    for (const r of outputRows) outputByAgent.set(r.agentId, Number(r.outputs));

    const gaps = completedRows
        .map((r) => ({
            agentId: r.agentId,
            division: r.division,
            completed: Number(r.completed),
            outputs: outputByAgent.get(r.agentId) ?? 0,
        }))
        .filter((g) => g.completed >= MIN_COMPLETED_TO_ALERT && g.outputs === 0);

    let paged = 0;
    for (const g of gaps) {
        try {
            const result = await notifyTrusteeAction({
                alertType: 'cross_division_pickup_gap',
                title: `Pickup gap: ${g.agentId} (${g.completed} completed, 0 written)`,
                message:
                    `Agent ${g.agentId} (${g.division ?? 'unknown div'}) marked ${g.completed} ` +
                    `tasks 'completed' in the last ${WINDOW_HOURS}h but produced ZERO files in ` +
                    `the auto-implementer's scan path. This is the cross-division silent-drop bug ` +
                    `the audit flagged. Either the agent isn't writing to ` +
                    `02_DIVISIONS/<div>/${g.agentId}/output/ or it's not writing at all.`,
                severity: 'high',
                fromAgent: 'SENTINEL',
                entity: g.agentId,
                cooldownSeconds: COOLDOWN_SECONDS,
                fingerprintInput: `cross_division_pickup_gap|${g.agentId}`,
                metadata: { agentId: g.agentId, division: g.division, completed: g.completed, windowHours: WINDOW_HOURS },
            });
            if (result.dedupe.send) paged++;
        } catch (err: any) {
            log(`[PICKUP-GAP] notify failed for ${g.agentId}: ${err?.message ?? err}`, 'cross-division-output-watch');
        }
    }

        log(
            `[PICKUP-GAP] scanned ${completedRows.length} active agents, found ${gaps.length} with completed-but-no-output, paged ${paged}`,
            'cross-division-output-watch',
        );
        return { ranAt: new Date(now), gaps, paged };
    } finally {
        inFlight = false;
    }
}

export function __resetPickupWatchStateForTests(): void {
    lastRunAt = 0;
    inFlight = false;
}
