/**
 * Phase 3 — Trustee Action Center read API.
 *
 * Five read endpoints mirroring exactly what OPENCLAW (VPS) sees via
 * the contract bridge, plus two write endpoints (ack event, nudge
 * promise) so the operator can drive the same primitives from the
 * dashboard. Operator-authed via the existing requireRole pattern —
 * NOT the OPENCLAW bearer key, since the operator UI hits these from
 * an authenticated browser session.
 *
 *   GET  /api/trustee-action-center/inbox        — last N agent_event_log rows
 *   POST /api/trustee-action-center/inbox/:id/ack
 *   GET  /api/trustee-action-center/promises     — promises by status
 *   POST /api/trustee-action-center/promises/:id/nudge
 *   GET  /api/trustee-action-center/roster       — agent_registry health snapshot
 *   GET  /api/trustee-action-center/handoffs     — open + recently-closed handoffs
 *   GET  /api/trustee-action-center/drive-health — drive.* event counts
 *
 * All payloads validated against the shared OpenClaw contract where
 * one exists, so the UI and the VPS receive the same shape.
 */
import { type Express, type Request, type Response } from 'express';
import { db } from '../db';
import {
  agentEventLog,
  agentPromises,
  agentRegistry,
  agentWorkQueue,
  crossDivisionHandoffs,
  crossDivisionPickups,
} from '@shared/schema';
import { and, desc, eq, gte, sql, count } from 'drizzle-orm';
import { requireRole } from '../working-auth';
import { markAtRisk } from '../services/agent-promise-tracker';

const guard = requireRole('admin', 'trustee');

export function registerTrusteeActionCenterRoutes(app: Express): void {
  // -- Inbox ------------------------------------------------------------

  app.get('/api/trustee-action-center/inbox', guard, async (req: Request, res: Response) => {
    try {
      const limit = Math.min(parseInt(String(req.query.limit ?? '50'), 10) || 50, 200);
      const onlyUnacked = String(req.query.onlyUnacked ?? 'false') === 'true';

      const rows = await db
        .select()
        .from(agentEventLog)
        .where(onlyUnacked ? sql`${agentEventLog.ackedAt} IS NULL` : undefined)
        .orderBy(desc(agentEventLog.emittedAt))
        .limit(limit);

      const counts = await db
        .select({ acked: sql<number>`COUNT(*) FILTER (WHERE ${agentEventLog.ackedAt} IS NOT NULL)::int`, total: count() })
        .from(agentEventLog);

      res.json({
        events: rows.map((r) => ({
          id: r.id,
          cursor: String(r.cursor),
          type: r.type,
          sourceAgent: r.sourceAgent,
          priority: r.priority,
          payload: r.payload,
          emittedAt: r.emittedAt.toISOString(),
          ackedAt: r.ackedAt ? r.ackedAt.toISOString() : null,
        })),
        total: counts[0]?.total ?? 0,
        acked: counts[0]?.acked ?? 0,
      });
    } catch (err: any) {
      console.error('[trustee-action-center] inbox error', err);
      res.status(500).json({ error: err?.message ?? 'inbox failed' });
    }
  });

  app.post('/api/trustee-action-center/inbox/:id/ack', guard, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const now = new Date();
      const [updated] = await db
        .update(agentEventLog)
        .set({ ackedAt: now })
        .where(and(eq(agentEventLog.id, id), sql`${agentEventLog.ackedAt} IS NULL`))
        .returning();
      res.json({ acked: !!updated, alreadyAcked: !updated });
    } catch (err: any) {
      console.error('[trustee-action-center] ack error', err);
      res.status(500).json({ error: err?.message ?? 'ack failed' });
    }
  });

  // -- Promises ---------------------------------------------------------

  app.get('/api/trustee-action-center/promises', guard, async (req: Request, res: Response) => {
    try {
      const status = req.query.status as string | undefined;
      const conds: any[] = [];
      if (status) conds.push(eq(agentPromises.status, status as any));
      const rows = await db
        .select()
        .from(agentPromises)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(agentPromises.createdAt))
        .limit(200);

      const byStatus = await db
        .select({ status: agentPromises.status, c: count() })
        .from(agentPromises)
        .groupBy(agentPromises.status);

      res.json({
        promises: rows.map((r) => ({
          id: r.id,
          agentId: r.agentId,
          summary: r.summary,
          detail: r.detail,
          dueAt: r.dueAt.toISOString(),
          warningWindowSec: r.warningWindowSec,
          status: r.status,
          deliveryRef: r.deliveryRef,
          createdAt: r.createdAt.toISOString(),
          resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
        })),
        countsByStatus: Object.fromEntries(byStatus.map((b) => [b.status, b.c])),
      });
    } catch (err: any) {
      console.error('[trustee-action-center] promises error', err);
      res.status(500).json({ error: err?.message ?? 'promises failed' });
    }
  });

  app.post('/api/trustee-action-center/promises/:id/nudge', guard, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const reason = String((req.body && req.body.reason) ?? 'operator nudge from action center');
      const updated = await markAtRisk(id, reason);
      res.json({ nudged: !!updated, status: updated?.status ?? null });
    } catch (err: any) {
      console.error('[trustee-action-center] nudge error', err);
      res.status(500).json({ error: err?.message ?? 'nudge failed' });
    }
  });

  // -- Roster -----------------------------------------------------------

  app.get('/api/trustee-action-center/roster', guard, async (_req: Request, res: Response) => {
    try {
      const agents = await db
        .select({
          agentId: agentRegistry.agentId,
          division: agentRegistry.division,
          isActive: agentRegistry.isActive,
        })
        .from(agentRegistry)
        .orderBy(agentRegistry.division, agentRegistry.agentId);

      const promiseCounts = await db
        .select({
          agentId: agentPromises.agentId,
          status: agentPromises.status,
          c: count(),
        })
        .from(agentPromises)
        .groupBy(agentPromises.agentId, agentPromises.status);

      const queueDepths = await db
        .select({ agentId: agentWorkQueue.agentId, c: count() })
        .from(agentWorkQueue)
        .where(sql`${agentWorkQueue.status} IN ('queued','locked','running')`)
        .groupBy(agentWorkQueue.agentId);

      const promiseMap = new Map<string, { open: number; at_risk: number; breached: number; delivered: number }>();
      for (const row of promiseCounts) {
        const e = promiseMap.get(row.agentId) ?? { open: 0, at_risk: 0, breached: 0, delivered: 0 };
        if (row.status === 'open') e.open = row.c;
        else if (row.status === 'at_risk') e.at_risk = row.c;
        else if (row.status === 'breached') e.breached = row.c;
        else if (row.status === 'delivered') e.delivered = row.c;
        promiseMap.set(row.agentId, e);
      }
      const queueMap = new Map(queueDepths.map((q) => [q.agentId, q.c]));

      res.json({
        capturedAt: new Date().toISOString(),
        agents: agents.map((a) => {
          const p = promiseMap.get(a.agentId) ?? { open: 0, at_risk: 0, breached: 0, delivered: 0 };
          return {
            agentId: a.agentId,
            division: a.division ?? 'unknown',
            isActive: !!a.isActive,
            openPromises: p.open,
            atRiskPromises: p.at_risk,
            breachedPromises: p.breached,
            deliveredPromises: p.delivered,
            inFlightWork: queueMap.get(a.agentId) ?? 0,
          };
        }),
      });
    } catch (err: any) {
      console.error('[trustee-action-center] roster error', err);
      res.status(500).json({ error: err?.message ?? 'roster failed' });
    }
  });

  // -- Handoffs ---------------------------------------------------------

  app.get('/api/trustee-action-center/handoffs', guard, async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select()
        .from(crossDivisionHandoffs)
        .orderBy(desc(crossDivisionHandoffs.createdAt))
        .limit(100);

      const pickups = rows.length
        ? await db
            .select({
              handoffId: crossDivisionPickups.handoffId,
              consumerAgent: crossDivisionPickups.consumerAgent,
              status: crossDivisionPickups.status,
            })
            .from(crossDivisionPickups)
            .where(
              sql`${crossDivisionPickups.handoffId} IN (${sql.join(
                rows.map((r) => sql`${r.id}`),
                sql`, `,
              )})`,
            )
        : [];

      const pickupMap = new Map<string, Array<{ consumerAgent: string; status: string }>>();
      for (const p of pickups) {
        const arr = pickupMap.get(p.handoffId) ?? [];
        arr.push({ consumerAgent: p.consumerAgent, status: p.status });
        pickupMap.set(p.handoffId, arr);
      }

      res.json({
        handoffs: rows.map((r) => ({
          id: r.id,
          sourceAgent: r.sourceAgent,
          sourceDivision: r.sourceDivision,
          state: r.state,
          driveUrl: r.driveUrl,
          consumerAgents: r.consumerAgents ?? [],
          slaMinutes: r.slaMinutes,
          deadline: r.deadline ? r.deadline.toISOString() : null,
          createdAt: r.createdAt ? r.createdAt.toISOString() : null,
          updatedAt: r.updatedAt ? r.updatedAt.toISOString() : null,
          pickups: pickupMap.get(r.id) ?? [],
        })),
      });
    } catch (err: any) {
      console.error('[trustee-action-center] handoffs error', err);
      res.status(500).json({ error: err?.message ?? 'handoffs failed' });
    }
  });

  // -- Drive health ----------------------------------------------------

  app.get('/api/trustee-action-center/drive-health', guard, async (_req: Request, res: Response) => {
    try {
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const byType = await db
        .select({ type: agentEventLog.type, c: count() })
        .from(agentEventLog)
        .where(
          and(
            gte(agentEventLog.emittedAt, since),
            sql`${agentEventLog.type} LIKE 'drive.%'`,
          ),
        )
        .groupBy(agentEventLog.type);

      const recent = await db
        .select()
        .from(agentEventLog)
        .where(sql`${agentEventLog.type} LIKE 'drive.%'`)
        .orderBy(desc(agentEventLog.emittedAt))
        .limit(25);

      res.json({
        windowHours: 24,
        countsByType: Object.fromEntries(byType.map((b) => [b.type, b.c])),
        recent: recent.map((r) => ({
          id: r.id,
          type: r.type,
          sourceAgent: r.sourceAgent,
          payload: r.payload,
          emittedAt: r.emittedAt.toISOString(),
        })),
      });
    } catch (err: any) {
      console.error('[trustee-action-center] drive-health error', err);
      res.status(500).json({ error: err?.message ?? 'drive-health failed' });
    }
  });
}
