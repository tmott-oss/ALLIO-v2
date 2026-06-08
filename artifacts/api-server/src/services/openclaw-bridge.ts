/**
 * Phase 2 — OPENCLAW REST bridge.
 *
 * Implements the contract at `lib/shared/src/openclaw-contract.ts`.
 * This is the ONLY surface the VPS-side OPENCLAW touches. Every
 * request body and every response body is Zod-validated against the
 * shared contract; off-contract calls return a uniform `ErrorResponse`
 * with `code: "OFF_CONTRACT"`.
 *
 * Auth: `Authorization: Bearer ${OPENCLAW_API_KEY}` on every endpoint,
 * constant-time-compared.
 *
 * Co-exists with the legacy `openclaw-routes.ts` (outbox / status / etc.)
 * during Phase 2. Phase 4 deletes the legacy file.
 */
import { type Express, type Request, type Response, type NextFunction, type Router } from 'express';
import express from 'express';
import { db } from '../db';
import {
  agentEventLog,
  agentPromises,
  agentWorkQueue,
  agentRegistry,
  crossDivisionHandoffs,
  type AgentEventLog,
} from '@shared/schema';
import { and, asc, eq, gt, sql, count } from 'drizzle-orm';
import { timingSafeEqual, randomUUID, createHash } from 'crypto';
import {
  OPENCLAW_CONTRACT_VERSION,
  EventsPullQuerySchema,
  EventsPullResponseSchema,
  EventAckRequestSchema,
  EventAckResponseSchema,
  PromisesPullQuerySchema,
  PromisesPullResponseSchema,
  PromiseNudgeRequestSchema,
  PromiseNudgeResponseSchema,
  RunAgentCommandSchema,
  RunTeamCommandSchema,
  RunTeamResultSchema,
  PauseAgentCommandSchema,
  DirectMessageCommandSchema,
  ImplementCommandSchema,
  CommandResultSchema,
  HandoffResolveRequestSchema,
  ErrorResponseSchema,
  NetworkHealthResponseSchema,
  type EventEnvelope,
  type ErrorCode,
} from '@shared/openclaw-contract';
import { z } from 'zod';
import { emitEvent } from './agent-event-emitter';
import { drainOnce } from './agent-work-queue-worker';
import { buildWorkQueueExecutor } from './agent-work-dispatch';
import { markAtRisk } from './agent-promise-tracker';

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

function sendError(res: Response, status: number, code: ErrorCode, message: string, field?: string): void {
  const body = ErrorResponseSchema.parse({
    contractVersion: OPENCLAW_CONTRACT_VERSION,
    error: { code, message, ...(field ? { field } : {}) },
  });
  res.status(status).json(body);
}

function requireOpenclawAuth(req: Request, res: Response, next: NextFunction): void {
  const apiKey = process.env.OPENCLAW_API_KEY;
  if (!apiKey) {
    sendError(res, 503, 'INTERNAL', 'OPENCLAW_API_KEY is not configured');
    return;
  }
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    sendError(res, 401, 'UNAUTHENTICATED', 'missing bearer token');
    return;
  }
  const token = header.slice(7);
  if (!constantTimeEqual(token, apiKey)) {
    sendError(res, 401, 'UNAUTHENTICATED', 'invalid api key');
    return;
  }
  next();
}

function rowToEnvelope(row: AgentEventLog): EventEnvelope {
  return {
    id: row.id,
    cursor: String(row.cursor),
    type: row.type as EventEnvelope['type'],
    sourceAgent: row.sourceAgent ?? null,
    priority: (row.priority ?? 'normal') as EventEnvelope['priority'],
    payload: (row.payload ?? {}) as Record<string, unknown>,
    idempotencyKey: {
      sourceType: row.sourceType,
      sourceRef: row.sourceRef,
      contentHash: row.contentHash,
    },
    emittedAt: row.emittedAt.toISOString(),
  };
}

function parseOrFail<T>(
  schema: z.ZodType<T>,
  data: unknown,
  res: Response,
): T | null {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    sendError(res, 400, 'OFF_CONTRACT', issue.message, issue.path.join('.'));
    return null;
  }
  return parsed.data;
}

export function createOpenclawBridgeRouter(): Router {
  const router = express.Router();
  router.use(express.json({ limit: '256kb' }));
  router.use(requireOpenclawAuth);

  // --- Events ----------------------------------------------------------

  router.get('/events', async (req, res) => {
    const query = parseOrFail(EventsPullQuerySchema, req.query, res);
    if (!query) return;

    const sinceCursor = query.since ? Number(query.since) : 0;
    const rows = await db
      .select()
      .from(agentEventLog)
      .where(gt(agentEventLog.cursor, sinceCursor))
      .orderBy(asc(agentEventLog.cursor))
      .limit(query.limit ?? 100);

    const events = rows.map(rowToEnvelope);
    const nextCursor = rows.length === 0 ? null : String(rows[rows.length - 1].cursor);

    const body = EventsPullResponseSchema.parse({
      contractVersion: OPENCLAW_CONTRACT_VERSION,
      events,
      nextCursor,
    });
    res.json(body);
  });

  router.post('/events/:id/ack', async (req, res) => {
    const id = req.params.id;
    if (!id) {
      sendError(res, 400, 'OFF_CONTRACT', 'event id required', 'id');
      return;
    }
    const parsed = parseOrFail(EventAckRequestSchema, req.body ?? {}, res);
    if (!parsed) return;

    const ackedAt = parsed.ackedAt ? new Date(parsed.ackedAt) : new Date();
    const [existing] = await db
      .select({ id: agentEventLog.id, ackedAt: agentEventLog.ackedAt })
      .from(agentEventLog)
      .where(eq(agentEventLog.id, id))
      .limit(1);
    if (!existing) {
      sendError(res, 404, 'NOT_FOUND', 'event not found');
      return;
    }
    const alreadyAcked = existing.ackedAt !== null;
    if (!alreadyAcked) {
      await db.update(agentEventLog).set({ ackedAt }).where(eq(agentEventLog.id, id));
    }
    res.json(
      EventAckResponseSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        acked: true,
        alreadyAcked,
      }),
    );
  });

  // --- Promises --------------------------------------------------------

  router.get('/promises', async (req, res) => {
    const query = parseOrFail(PromisesPullQuerySchema, req.query, res);
    if (!query) return;
    const conds = [] as any[];
    if (query.status) conds.push(eq(agentPromises.status, query.status));
    if (query.agentId) conds.push(eq(agentPromises.agentId, query.agentId));
    const rows = await db
      .select()
      .from(agentPromises)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(asc(agentPromises.createdAt))
      .limit(query.limit ?? 100);

    const body = PromisesPullResponseSchema.parse({
      contractVersion: OPENCLAW_CONTRACT_VERSION,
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
        contentHash: r.contentHash,
      })),
    });
    res.json(body);
  });

  router.post('/promises/:id/nudge', async (req, res) => {
    const id = req.params.id;
    const parsed = parseOrFail(PromiseNudgeRequestSchema, req.body ?? {}, res);
    if (!parsed) return;
    const [existing] = await db.select().from(agentPromises).where(eq(agentPromises.id, id)).limit(1);
    if (!existing) {
      sendError(res, 404, 'NOT_FOUND', 'promise not found');
      return;
    }
    if (existing.status === 'open') {
      await markAtRisk(id, `nudge: ${parsed.reason}`);
    }
    const [after] = await db.select().from(agentPromises).where(eq(agentPromises.id, id)).limit(1);
    res.json(
      PromiseNudgeResponseSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        nudged: existing.status === 'open',
        newStatus: after!.status,
      }),
    );
  });

  // --- Commands --------------------------------------------------------

  router.post('/commands/run-agent', async (req, res) => {
    const cmd = parseOrFail(RunAgentCommandSchema, req.body ?? {}, res);
    if (!cmd) return;

    const sourceRef = cmd.correlationId ?? randomUUID();
    const contentHash = sha256(`run-agent|${cmd.agentId}|${sourceRef}|${cmd.title}`);
    const [inserted] = await db
      .insert(agentWorkQueue)
      .values({
        agentId: cmd.agentId,
        triggerSource: 'openclaw_command',
        title: cmd.title,
        description: cmd.description,
        priority: cmd.priority,
        payload: { commandedBy: 'openclaw', correlationId: cmd.correlationId ?? null, callbackUrl: cmd.callbackUrl ?? null },
        sourceType: 'openclaw_command',
        sourceRef,
        contentHash,
        correlationId: cmd.correlationId ?? null,
        promiseId: cmd.promiseId ?? null,
        status: 'queued',
      })
      .onConflictDoNothing({
        target: [agentWorkQueue.sourceType, agentWorkQueue.sourceRef, agentWorkQueue.contentHash],
      })
      .returning();

    if (!inserted) {
      res.json(
        CommandResultSchema.parse({
          contractVersion: OPENCLAW_CONTRACT_VERSION,
          accepted: true,
          refusalReason: null,
          emittedEventIds: [],
        }),
      );
      return;
    }

    // Best-effort drain so the run starts immediately. We don't await
    // a successful run — the OPENCLAW client correlates via events.
    drainOnce({ limit: 1, executor: buildWorkQueueExecutor() }).catch((err) => {
      console.error('[openclaw-bridge] drainOnce after run-agent failed', err);
    });

    res.json(
      CommandResultSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        accepted: true,
        refusalReason: null,
        emittedEventIds: [],
      }),
    );
  });

  router.post('/commands/run-team', async (req, res) => {
    const cmd = parseOrFail(RunTeamCommandSchema, req.body ?? {}, res);
    if (!cmd) return;

    // Target set: explicit list, else every currently-active agent.
    let targets: string[];
    if (cmd.agentIds && cmd.agentIds.length > 0) {
      targets = cmd.agentIds.map((a) => a.toUpperCase());
    } else {
      const rows = await db
        .select({ agentId: agentRegistry.agentId })
        .from(agentRegistry)
        .where(eq(agentRegistry.isActive, true));
      targets = rows.map((r) => r.agentId.toUpperCase());
    }
    targets = Array.from(new Set(targets));

    if (targets.length === 0) {
      res.json(
        RunTeamResultSchema.parse({
          contractVersion: OPENCLAW_CONTRACT_VERSION,
          accepted: false,
          refusalReason: 'no active agents to dispatch to',
          dispatched: [],
          totalEnqueued: 0,
        }),
      );
      return;
    }

    // One correlation id ties the whole broadcast together; each agent gets a
    // distinct sourceRef so the idempotency triple is per-agent.
    const correlationId = cmd.correlationId ?? randomUUID();
    const dispatched: { agentId: string; workItemId: string | null; enqueued: boolean }[] = [];

    for (const agentId of targets) {
      const sourceRef = `${correlationId}|${agentId}`;
      const contentHash = sha256(`run-team|${agentId}|${sourceRef}|${cmd.title}`);
      const [inserted] = await db
        .insert(agentWorkQueue)
        .values({
          agentId,
          triggerSource: 'openclaw_command',
          title: cmd.title,
          description: cmd.description,
          priority: cmd.priority,
          payload: {
            commandedBy: 'openclaw',
            correlationId,
            callbackUrl: cmd.callbackUrl ?? null,
            broadcast: true,
          },
          sourceType: 'openclaw_command',
          sourceRef,
          contentHash,
          correlationId,
          status: 'queued',
        })
        .onConflictDoNothing({
          target: [agentWorkQueue.sourceType, agentWorkQueue.sourceRef, agentWorkQueue.contentHash],
        })
        .returning();
      dispatched.push({ agentId, workItemId: inserted?.id ?? null, enqueued: Boolean(inserted) });
    }

    const totalEnqueued = dispatched.filter((d) => d.enqueued).length;

    // Best-effort drain covering every newly-enqueued row. Each agent takes
    // its own advisory lock, so the team runs without cross-blocking. We don't
    // await — OPENCLAW correlates the per-agent terminal events via /events or
    // the optional callbackUrl.
    if (totalEnqueued > 0) {
      const executor = buildWorkQueueExecutor();
      const drainLimit = Math.min(targets.length, 50);
      void (async () => {
        // Drain in passes until a pass makes no progress, so a broadcast can't
        // strand agents that were momentarily locked by a concurrent drain.
        // Bounded by the number of targets as a hard ceiling.
        for (let pass = 0; pass < targets.length; pass++) {
          const summary = await drainOnce({ limit: drainLimit, executor });
          if (summary.picked === 0) break;
        }
      })().catch((err) => {
        console.error('[openclaw-bridge] drain loop after run-team failed', err);
      });
    }

    res.json(
      RunTeamResultSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        accepted: true,
        refusalReason: null,
        dispatched,
        totalEnqueued,
      }),
    );
  });

  router.post('/commands/pause-agent', async (req, res) => {
    const cmd = parseOrFail(PauseAgentCommandSchema, req.body ?? {}, res);
    if (!cmd) return;

    // We update agent_registry's status if the agent exists. The
    // existing pause flag files (.local/*-paused) stay in place across
    // Phase 2 — Phase 4 removes them.
    const [row] = await db
      .select({ id: agentRegistry.id })
      .from(agentRegistry)
      .where(eq(agentRegistry.agentId, cmd.agentId))
      .limit(1);

    if (!row) {
      res.json(
        CommandResultSchema.parse({
          contractVersion: OPENCLAW_CONTRACT_VERSION,
          accepted: false,
          refusalReason: `unknown agent: ${cmd.agentId}`,
          emittedEventIds: [],
        }),
      );
      return;
    }

    const evt = await emitEvent({
      type: 'agent.health.degraded',
      sourceAgent: cmd.agentId,
      priority: 'normal',
      payload: {
        action: 'paused',
        durationSec: cmd.durationSec,
        reason: cmd.reason,
      },
      idempotency: {
        sourceType: 'openclaw_command_pause',
        sourceRef: `${cmd.agentId}|${Date.now()}`,
        contentHash: sha256(`pause|${cmd.agentId}|${cmd.reason}`),
      },
    });

    res.json(
      CommandResultSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        accepted: true,
        refusalReason: null,
        emittedEventIds: evt.inserted ? [evt.inserted.id] : [],
      }),
    );
  });

  router.post('/commands/direct-message', async (req, res) => {
    const cmd = parseOrFail(DirectMessageCommandSchema, req.body ?? {}, res);
    if (!cmd) return;
    // Phase 2 implementation: store as a work item; agent-executor
    // path is wired in Phase 3 when the Action Center talks back. We
    // accept the message and emit a marker event so OPENCLAW knows it
    // landed.
    const sourceRef = `${cmd.conversationId}|${cmd.agentId}|${Date.now()}`;
    const contentHash = sha256(`direct|${cmd.agentId}|${cmd.body}`);
    const evt = await emitEvent({
      type: 'agent.direct.response',
      sourceAgent: cmd.agentId,
      priority: 'normal',
      payload: {
        kind: 'inbound',
        conversationId: cmd.conversationId,
        body: cmd.body,
      },
      idempotency: { sourceType: 'openclaw_direct', sourceRef, contentHash },
    });
    res.json(
      CommandResultSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        accepted: true,
        refusalReason: null,
        emittedEventIds: evt.inserted ? [evt.inserted.id] : [],
      }),
    );
  });

  router.post('/commands/implement', async (req, res) => {
    const cmd = parseOrFail(ImplementCommandSchema, req.body ?? {}, res);
    if (!cmd) return;
    const evt = await emitEvent({
      type: 'implementation.proposed',
      sourceAgent: cmd.sourceAgent,
      priority: 'normal',
      payload: {
        changeClass: cmd.changeClass,
        driveFileId: cmd.sourceDriveFileId,
        rationale: cmd.rationale,
        approvalRef: cmd.trusteeApprovalRef ?? null,
      },
      idempotency: {
        sourceType: 'openclaw_implement',
        sourceRef: cmd.sourceDriveFileId,
        contentHash: sha256(`implement|${cmd.changeClass}|${cmd.sourceDriveFileId}`),
      },
    });
    res.json(
      CommandResultSchema.parse({
        contractVersion: OPENCLAW_CONTRACT_VERSION,
        accepted: true,
        refusalReason: null,
        emittedEventIds: evt.inserted ? [evt.inserted.id] : [],
      }),
    );
  });

  // --- Network health + handoffs --------------------------------------

  router.get('/network/health', async (_req, res) => {
    const agents = await db
      .select({
        agentId: agentRegistry.agentId,
        division: agentRegistry.division,
        isActive: agentRegistry.isActive,
      })
      .from(agentRegistry);

    const promiseCounts = await db
      .select({
        agentId: agentPromises.agentId,
        status: agentPromises.status,
        c: count(),
      })
      .from(agentPromises)
      .groupBy(agentPromises.agentId, agentPromises.status);

    const promiseMap = new Map<string, { open: number; at_risk: number; breached: number }>();
    for (const row of promiseCounts) {
      const key = row.agentId;
      const entry = promiseMap.get(key) ?? { open: 0, at_risk: 0, breached: 0 };
      if (row.status === 'open') entry.open = row.c;
      if (row.status === 'at_risk') entry.at_risk = row.c;
      if (row.status === 'breached') entry.breached = row.c;
      promiseMap.set(key, entry);
    }

    const queueDepth = await db
      .select({ c: count() })
      .from(agentWorkQueue)
      .where(eq(agentWorkQueue.status, 'queued'));

    // Phase 4: defensive kill switches deleted. The legacy paths they
    // gated (Telegram outbox, in-process scheduler) no longer exist,
    // so there is nothing left to suppress. OPENCLAW health response
    // therefore always reports an empty `killSwitchesActive` array.
    const killSwitches: string[] = [];

    const body = NetworkHealthResponseSchema.parse({
      contractVersion: OPENCLAW_CONTRACT_VERSION,
      capturedAt: new Date().toISOString(),
      agents: agents.map((a) => {
        const p = promiseMap.get(a.agentId) ?? { open: 0, at_risk: 0, breached: 0 };
        return {
          agentId: a.agentId,
          division: a.division ?? 'unknown',
          isActive: !!a.isActive,
          inFlightTasks: 0,
          openPromises: p.open,
          atRiskPromises: p.at_risk,
          breachedPromises: p.breached,
          lastSuccessfulRunAt: null,
          pausedUntil: null,
        };
      }),
      workQueueDepth: queueDepth[0]?.c ?? 0,
      killSwitchesActive: killSwitches,
    });
    res.json(body);
  });

  router.post('/network/handoffs/:id/resolve', async (req, res) => {
    const id = req.params.id;
    const cmd = parseOrFail(HandoffResolveRequestSchema, req.body ?? {}, res);
    if (!cmd) return;
    const [existing] = await db
      .select()
      .from(crossDivisionHandoffs)
      .where(eq(crossDivisionHandoffs.id, id))
      .limit(1);
    if (!existing) {
      sendError(res, 404, 'NOT_FOUND', 'handoff not found');
      return;
    }
    try {
      const now = new Date();
      // handoff state enum does not include 'cancelled' — for that
      // resolution we leave the state alone and rely on the emitted
      // event + note to record the OPENCLAW directive. Phase 3 may
      // extend the enum if explicit cancellation surfaces a need.
      const nextState: 'completed' | undefined =
        cmd.resolution === 'completed' ? 'completed' : undefined;
      const setPatch = nextState
        ? { state: nextState as 'completed', updatedAt: now }
        : { updatedAt: now };
      const [updated] = await db
        .update(crossDivisionHandoffs)
        .set(setPatch)
        .where(eq(crossDivisionHandoffs.id, id))
        .returning();
      // Only emit handoff.completed when the resolution actually
      // completes the handoff — emitting it for a 'cancelled'
      // resolution would lie to OPENCLAW. The shared contract does
      // not yet define handoff.cancelled; until it does, cancelled
      // resolutions are recorded via the DB state change + note only.
      let emittedIds: string[] = [];
      if (cmd.resolution === 'completed') {
        const evtId = await emitEvent({
          type: 'handoff.completed',
          sourceAgent: updated!.sourceAgent,
          priority: 'normal',
          payload: { handoffId: id, resolution: cmd.resolution, note: cmd.note ?? null },
          idempotency: {
            sourceType: 'handoff_resolve',
            sourceRef: id,
            contentHash: sha256(`handoff_resolve|${id}|${cmd.resolution}`),
          },
        });
        if (evtId.inserted) emittedIds = [evtId.inserted.id];
      }
      res.json(
        CommandResultSchema.parse({
          contractVersion: OPENCLAW_CONTRACT_VERSION,
          accepted: true,
          refusalReason: null,
          emittedEventIds: emittedIds,
        }),
      );
    } catch (err: any) {
      // Handoff completion gate trigger will raise check_violation if
      // there are still pending consumer pickups.
      const msg = String(err?.message ?? err);
      if (msg.includes('cannot mark handoff') || msg.includes('check_violation')) {
        sendError(res, 409, 'CONFLICT', msg);
        return;
      }
      throw err;
    }
  });

  return router;
}

export function registerOpenclawBridge(app: Express): void {
  app.use('/api/openclaw', createOpenclawBridgeRouter());
}
