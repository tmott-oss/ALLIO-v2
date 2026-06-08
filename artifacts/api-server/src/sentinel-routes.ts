import { Express, Request, Response } from 'express';
import { orchestrator, validateProviderCredentials, AGENT_MODEL_ASSIGNMENTS, SPECIALIZED_SERVICE_AGENTS } from './services/sentinel-orchestrator';
import { AGENT_DIVISIONS, Division } from './services/sentinel';
import { requireRole } from './working-auth';
import { storage } from './storage';
import { executeAgentTask } from './services/agent-executor';
import {
  listRecentHandoffs,
  recordPickup,
  sweepOverdueHandoffs,
  getMuseHandoffAuditSnapshot,
  backfillMuseHandoffs,
  reconcileHandoffs,
} from './services/cross-division-handoff';
import { notifyTrusteeAction } from './services/agent-trustee-compat';
import {
  generateCrossDivisionIntegrityReport,
  listIntegrityReports,
} from './services/cross-division-metrics';
import {
  listRecentWhatsApp,
  whatsappStatus,
  retryWhatsAppMessage,
  handleMetaStatusWebhook,
  handleTwilioStatusWebhook,
  verifyMetaWebhookSignature,
  verifyTwilioWebhookSignature,
} from './services/whatsapp-notifier';
// Phase 4: `services/openclaw` deleted. Telegram outbox visibility is
// retired — the `openclaw_messages` table is historical-only. The
// `/api/sentinel/telegram/*` endpoints below now return a `retired`
// stub so the WhatsApp/Telegram parity panel still renders.
import {
  getChannelStatuses,
  telegramStatus as telegramChannelStatus,
  recordChannelTest,
} from './services/channel-status';
import { db } from './db';
import { userNotifications, whatsappOutbox, openclawMessages, openclawTasks, implementationQueue } from '@shared/schema';
import { and, desc, eq, gte, inArray, sql as drizzleSql } from 'drizzle-orm';
import * as crypto from 'crypto';

// Sentinel is an internal system component. Bypass session auth for internal agent operations 
// originating from localhost, otherwise require admin role.
const adminOnly = (req: any, res: any, next: any) => {
  const ip = req.ip || req.connection?.remoteAddress;
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') {
    return next();
  }
  return requireRole('admin')(req, res, next);
};

// System Audit endpoints are visible to both admins and trustees so the
// trustee dashboard can render the latest report and trigger a manual run.
const adminOrTrustee = (req: any, res: any, next: any) => {
  const ip = req.ip || req.connection?.remoteAddress;
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') {
    return next();
  }
  return requireRole('admin', 'trustee')(req, res, next);
};
export function registerSentinelRoutes(app: Express): void {
  app.post('/api/sentinel/initialize', adminOnly, async (_req: Request, res: Response) => {
    try {
      const result = await orchestrator.initialize();
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/status', adminOnly, async (_req: Request, res: Response) => {
    try {
      const status = await orchestrator.getNetworkStatus();
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/agents', adminOnly, async (_req: Request, res: Response) => {
    try {
      const agents = await orchestrator.getAllAgents();
      res.json({ agents, count: agents.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Live boot self-test exposed over HTTP. MUST be registered
  // BEFORE the `/agents/:agentId` catch-all below or Express will route
  // GET /agents/health into the parameterised handler and return 404.
  // Cached for 60s in-memory unless ?force=1.
  let _cachedAgentHealth: { at: number; report: any } | null = null;
  // Operator re-enable flow: rerun probes, persist isActive transitions
  // to agent_registry. Use after credentials are repaired to bring
  // fail-closed agents back online without a process restart.
  app.post('/api/sentinel/agents/health', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const result = await orchestrator.reprobeAndPersist();
      _cachedAgentHealth = { at: Date.now(), report: result.probes };
      res.json({
        success: true,
        total: result.total,
        offlineCount: result.offline.length,
        activatedCount: result.activated.length,
        activated: result.activated,
        offline: result.offline,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/agents/health', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const force = req.query?.force === '1' || req.query?.force === 'true';
      const now = Date.now();
      const { runProviderProbes, runAgentSelfTests, getCachedAgentSelfTests } = await import('./services/agent-self-test');
      const { AGENT_MODEL_ASSIGNMENTS, STATIC_OFFLINE_AGENTS } = await import('./services/sentinel-orchestrator');

      let probes;
      if (!force && _cachedAgentHealth && (now - _cachedAgentHealth.at) < 60_000) {
        probes = _cachedAgentHealth.report;
      } else {
        probes = await runProviderProbes({ force });
        _cachedAgentHealth = { at: now, report: probes };
      }

      // Per-agent results — populated at boot by the orchestrator. If empty
      // (e.g. operator hit /agents/health before orchestrator.initialize()
      // finished), or `force=1`, run them on demand.
      let agentResults: Map<string, import('./services/agent-self-test').AgentProbeResult>;
      const cachedAgent = getCachedAgentSelfTests();
      if (!force && cachedAgent.results.size > 0) {
        agentResults = cachedAgent.results;
      } else {
        agentResults = await runAgentSelfTests(
          AGENT_MODEL_ASSIGNMENTS,
          probes,
          { staticOffline: STATIC_OFFLINE_AGENTS, concurrency: 6, force },
        );
      }

      // Pull persisted registry rows (division, lastActivityAt, isActive,
      // pendingTasks, completedTasks) so /agents/health is a complete
      // operator view, not just a probe summary.
      const { db } = await import('./db');
      const { agentRegistry, agentTasks } = await import('@shared/schema');
      const { eq, desc, and, sql: dsql } = await import('drizzle-orm');
      const registryRows = await db.select().from(agentRegistry);
      const registryByUpper = new Map(registryRows.map((r: any) => [r.agentId.toUpperCase(), r]));

      // Pull the most-recent successfully-completed task per agent (cheap:
      // single SQL, grouped by agent_id).
      let lastSuccessByAgent = new Map<string, { taskId: string; title: string; completedAt: Date }>();
      try {
        const successes: any = await db.execute(dsql`
          SELECT DISTINCT ON (agent_id)
            agent_id, id AS task_id, title, updated_at
          FROM agent_tasks
          WHERE status = 'completed'
          ORDER BY agent_id, updated_at DESC
        `);
        const rows = (successes.rows ?? successes ?? []) as any[];
        for (const r of rows) {
          lastSuccessByAgent.set(String(r.agent_id).toUpperCase(), {
            taskId: r.task_id,
            title: r.title,
            completedAt: r.updated_at,
          });
        }
      } catch (e: any) {
        console.warn('[sentinel/agents/health] lastSuccessfulTask query failed:', e?.message ?? e);
      }

      const probeAtIso = new Date(_cachedAgentHealth?.at ?? now).toISOString();

      const agentRows = Object.entries(AGENT_MODEL_ASSIGNMENTS).map(([agentId, cfg]: [string, any]) => {
        const probe = probes[cfg.provider];
        const staticReason = STATIC_OFFLINE_AGENTS[agentId];
        const reg: any = registryByUpper.get(agentId.toUpperCase());
        const agentProbe = agentResults.get(agentId);

        let status: 'live' | 'offline' = 'live';
        let reason = '';
        let credentialStatus: 'live' | 'unconfigured' | 'failing' = 'live';
        let operationalState: 'operational' | 'static_offline' | 'provider_down' | 'model_down' | 'unknown_provider' = 'operational';

        if (!probe) {
          credentialStatus = 'failing';
          operationalState = 'unknown_provider';
        } else if (probe.status === 'unconfigured') {
          credentialStatus = 'unconfigured';
        } else if (!probe.usable) {
          credentialStatus = 'failing';
        }

        // Per-agent probe is authoritative when present.
        if (staticReason) {
          status = 'offline';
          operationalState = 'static_offline';
          reason = staticReason;
        } else if (agentProbe && agentProbe.status !== 'live') {
          status = 'offline';
          operationalState = agentProbe.status === 'unconfigured' ? 'provider_down' : 'model_down';
          reason = `agent self-test ${agentProbe.status}: ${agentProbe.reason}`;
        } else if (!probe) {
          status = 'offline';
          reason = `Unknown provider "${cfg.provider}"`;
        } else if (!probe.usable) {
          status = 'offline';
          operationalState = 'provider_down';
          reason = `${cfg.provider} probe ${probe.status}: ${probe.reason}`;
        }

        const lastSuccess = lastSuccessByAgent.get(agentId.toUpperCase());

        return {
          agentId,
          provider: cfg.provider,
          model: cfg.model,
          division: reg?.division ?? null,
          status,
          reason,
          credentialStatus,
          operationalState,
          lastSelfTestAt: agentProbe?.at ?? probeAtIso,
          lastSelfTestResult: agentProbe
            ? { status: agentProbe.status, latencyMs: agentProbe.latencyMs, reason: agentProbe.reason }
            : (probe ? { status: probe.status, latencyMs: probe.latencyMs, reason: probe.reason } : null),
          lastSuccessfulTask: lastSuccess
            ? { taskId: lastSuccess.taskId, title: lastSuccess.title, completedAt: lastSuccess.completedAt }
            : null,
          lastActivityAt: reg?.lastActivityAt ?? null,
          pendingTasks: reg?.pendingTasks ?? 0,
          completedTasks: reg?.completedTasks ?? 0,
          isActiveInRegistry: reg?.isActive ?? null,
        };
      });

      const summary = {
        total: agentRows.length,
        live: agentRows.filter(a => a.status === 'live').length,
        offline: agentRows.filter(a => a.status === 'offline').length,
        staticOffline: agentRows.filter(a => a.operationalState === 'static_offline').length,
        cachedAtMs: _cachedAgentHealth?.at ?? now,
        cacheAgeMs: now - (_cachedAgentHealth?.at ?? now),
      };

      const nowIso = new Date().toISOString();
      res.json({ timestamp: nowIso, checkedAt: nowIso, summary, providers: probes, agents: agentRows });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/agents/:agentId', adminOnly, async (req: Request, res: Response) => {
    try {
      const agent = await orchestrator.getAgent(req.params.agentId);
      if (!agent) {
        return res.status(404).json({ error: 'Agent not found' });
      }
      res.json(agent);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/divisions', adminOnly, async (_req: Request, res: Response) => {
    try {
      const divisions = Object.entries(AGENT_DIVISIONS).map(([key, info]) => ({
        id: key,
        ...info,
      }));
      res.json({ divisions });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/divisions/:division', adminOnly, async (req: Request, res: Response) => {
    try {
      const division = req.params.division as Division;
      if (!AGENT_DIVISIONS[division]) {
        return res.status(404).json({ error: 'Division not found' });
      }
      const status = await orchestrator.getDivisionStatus(division);
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/tasks', adminOnly, async (req: Request, res: Response) => {
    try {
      const { agentId, title, description, priority, evidenceType, dueDate } = req.body;
      if (!agentId || !title || !description) {
        return res.status(400).json({ error: 'agentId, title, and description are required' });
      }
      const task = await orchestrator.assignTask({
        agentId,
        title,
        description,
        priority,
        evidenceType,
        dueDate: dueDate ? new Date(dueDate) : undefined,
      });
      res.json(task);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/tasks', adminOnly, async (_req: Request, res: Response) => {
    try {
      const tasks = await orchestrator.getPendingTasks();
      res.json({ tasks, count: tasks.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/tasks/:agentId', adminOnly, async (req: Request, res: Response) => {
    try {
      const tasks = await orchestrator.getTasksByAgent(req.params.agentId);
      res.json({ tasks, count: tasks.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/tasks/:taskId/complete', adminOnly, async (req: Request, res: Response) => {
    try {
      const { outputUrl } = req.body;
      if (!outputUrl) {
        return res.status(400).json({ error: 'outputUrl (Drive link) is required for Integrity Mandate compliance' });
      }
      const success = await orchestrator.completeTask(req.params.taskId, outputUrl);
      if (!success) {
        return res.status(400).json({ error: 'Task completion failed - evidence not verified' });
      }
      res.json({ success: true, message: 'Task completed with verified evidence' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // -----------------------------------------------------------------
  // Cross-Division Handoffs (MUSE → consumers pickup tracking)
  // -----------------------------------------------------------------
  const HANDOFF_STATES = ['open', 'picked_up', 'derived', 'completed', 'overdue'] as const;
  type HandoffState = typeof HANDOFF_STATES[number];
  const PICKUP_STATUSES = ['started', 'completed', 'failed'] as const;
  type PickupStatus = typeof PICKUP_STATUSES[number];

  app.get('/api/sentinel/handoffs', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const consumer = typeof req.query.consumer === 'string' ? req.query.consumer : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state : undefined;
      const state: HandoffState | undefined =
        rawState && (HANDOFF_STATES as readonly string[]).includes(rawState)
          ? (rawState as HandoffState)
          : undefined;
      const sourceAgent = typeof req.query.sourceAgent === 'string' ? req.query.sourceAgent : undefined;
      const division = typeof req.query.division === 'string' ? req.query.division : undefined;
      const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
      let handoffs = await listRecentHandoffs({ consumer, state, sourceAgent, limit });
      // Optional per-division filter: include handoffs where the source division
      // matches OR any pickup's consumer agent belongs to the requested division.
      if (division) {
        const { db } = await import('./db');
        const { agentRegistry } = await import('@shared/schema');
        const reg = await db.select({ agentId: agentRegistry.agentId, division: agentRegistry.division }).from(agentRegistry);
        const agentDiv = new Map<string, string>();
        for (const r of reg) agentDiv.set(r.agentId.toUpperCase(), r.division as string);
        handoffs = handoffs.filter(h => {
          if (h.handoff.sourceDivision === division) return true;
          for (const p of h.pickups) {
            if (agentDiv.get(p.consumerAgent.toUpperCase()) === division) return true;
          }
          return false;
        });
      }
      res.json({ handoffs, count: handoffs.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/handoffs/audit', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const rawWindow = req.query.windowHours ? Number(req.query.windowHours) : 24;
      const windowHours = Number.isFinite(rawWindow) ? Math.min(Math.max(rawWindow, 1), 24 * 30) : 24;
      const snapshot = await getMuseHandoffAuditSnapshot(windowHours);
      res.json(snapshot);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/handoffs/:handoffId/pickup', adminOnly, async (req: Request, res: Response) => {
    try {
      const { consumerAgent, status, derivedTaskId, derivedArtifactUrl, derivedDriveFileId, notes } = req.body ?? {};
      if (!consumerAgent || typeof consumerAgent !== 'string') {
        return res.status(400).json({ error: 'consumerAgent is required' });
      }
      let typedStatus: PickupStatus | undefined;
      if (status !== undefined) {
        if (typeof status !== 'string' || !(PICKUP_STATUSES as readonly string[]).includes(status)) {
          return res.status(400).json({ error: `status must be one of: ${PICKUP_STATUSES.join(', ')}` });
        }
        typedStatus = status as PickupStatus;
      }
      const pickup = await recordPickup({
        handoffId: req.params.handoffId,
        consumerAgent,
        status: typedStatus,
        derivedTaskId,
        derivedArtifactUrl,
        derivedDriveFileId,
        notes,
      });
      res.json({ success: true, pickup });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // -----------------------------------------------------------------
  // SENTINEL alert dedupe (Task #219)
  // -----------------------------------------------------------------
  app.get('/api/sentinel/alert-dedupe', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { listRecentAlertDedupe } = await import('./services/sentinel-alert-dedupe');
      const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 50;
      const rows = await listRecentAlertDedupe(limit);
      res.json({ rows, count: rows.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/alert-dedupe/resolve', adminOnly, async (req: Request, res: Response) => {
    try {
      const { alertType, entity, severity, bucket } = req.body ?? {};
      if (!alertType || !entity || !severity) {
        return res.status(400).json({ error: 'alertType, entity, and severity are required' });
      }
      const { markAlertResolved } = await import('./services/sentinel-alert-dedupe');
      const updated = await markAlertResolved({ alertType, entity, severity, bucket });
      res.json({ success: true, updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/sentinel/alert-dedupe/:alertKey', adminOnly, async (req: Request, res: Response) => {
    try {
      const { clearAlertDedupeByKey } = await import('./services/sentinel-alert-dedupe');
      const deleted = await clearAlertDedupeByKey(req.params.alertKey);
      res.json({ success: true, deleted });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/alert-dedupe/drain-backfill', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { drainBackfillDuplicates } = await import('./services/sentinel-alert-dedupe');
      const result = await drainBackfillDuplicates();
      res.json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // ON-DEMAND DATA-CATEGORY SELF-HEAL
  // Operators who spot a "Database missing data category" alert in the sentinel
  // feed can close the gap immediately instead of setting
  // AUTO_PROVISION_MISSING_ENUM_TYPES and waiting for a restart. This runs the
  // SAME guarded routine the boot path uses: it detects missing enum *types*,
  // issues only the purely-additive CREATE TYPE for each (the additive-only
  // guard rejects anything destructive), and persists the same distinct
  // "auto-provisioned" alert. Categories it can't safely auto-create are
  // reported back as still needing a reviewed migration.
  app.post('/api/sentinel/data-categories/heal', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const { detectMissingEnumTypes, autoProvisionMissingEnumTypes } = await import('./ensure-enums');
      const missing = await detectMissingEnumTypes();

      if (missing.length === 0) {
        return res.json({
          success: true,
          missingBefore: 0,
          provisioned: [],
          stillMissing: [],
          message: 'No missing data categories detected — nothing to heal.',
        });
      }

      const { provisioned, failed } = await autoProvisionMissingEnumTypes(
        missing,
        (message) => console.log(`[sentinel/data-categories/heal] ${message}`),
      );

      const { sentinel } = await import('./services/sentinel');
      // Record exactly what self-healed as the same distinct sentinel alert the
      // boot path uses.
      if (provisioned.length > 0) {
        await sentinel.notifyProvisionedDataCategories(provisioned);
      }
      // Anything we couldn't safely auto-create still needs a reviewed migration.
      const stillMissing = failed.map((f) => f.type);
      if (stillMissing.length > 0) {
        await sentinel.notifyMissingDataCategories(stillMissing);
      }

      res.json({
        success: true,
        missingBefore: missing.length,
        provisioned: provisioned.map((t) => ({ name: t.name, createTypeSql: t.createTypeSql })),
        stillMissing: failed.map((f) => ({
          name: f.type.name,
          createTypeSql: f.type.createTypeSql,
          error: f.error,
        })),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // OPERATOR KILL SWITCH — cancel ALL in-flight auto-implementer / openclaw
  // jobs in a single call. Filed 2026-05-28 after the overnight Telegram
  // flood. Cancels:
  //   - openclaw_tasks rows with status in ('pending','in_progress')
  //   - openclaw_messages outbound rows with status='pending'
  //   - implementation_queue rows with status in ('queued','in_progress')
  // Safe to call repeatedly; second call returns counts of 0. Does NOT touch
  // rows that already reached a terminal state (completed/sent/cancelled).
  // Hit from the Replit deployment shell:
  //   curl -sS -X POST http://localhost:5000/api/sentinel/jobs/kill-all
  // ─────────────────────────────────────────────────────────────────────────
  app.post('/api/sentinel/jobs/kill-all', adminOnly, async (_req: Request, res: Response) => {
    try {
      const cancelledAt = new Date();
      const cancelReason = 'Operator kill-all 2026-05-28: paused pending sentinel rewrite';

      const cancelledTasks = await db
        .update(openclawTasks)
        .set({
          status: 'cancelled',
          errorMessage: cancelReason,
          completedAt: cancelledAt,
          updatedAt: cancelledAt,
        })
        .where(inArray(openclawTasks.status, ['pending', 'in_progress']))
        .returning({ id: openclawTasks.id });

      const cancelledMessages = await db
        .update(openclawMessages)
        .set({
          status: 'cancelled',
          lastError: cancelReason,
          lastAttemptAt: cancelledAt,
        })
        .where(eq(openclawMessages.status, 'pending'))
        .returning({ id: openclawMessages.id });

      const cancelledQueue = await db
        .update(implementationQueue)
        .set({
          status: 'cancelled',
          updatedAt: cancelledAt,
        })
        .where(inArray(implementationQueue.status, ['queued', 'in_progress']))
        .returning({ id: implementationQueue.id });

      console.log(
        `[SENTINEL] kill-all executed: ${cancelledTasks.length} tasks, ${cancelledMessages.length} outbound messages, ${cancelledQueue.length} queue rows cancelled.`,
      );

      res.json({
        success: true,
        cancelled: {
          openclawTasks: cancelledTasks.length,
          openclawMessagesOutbound: cancelledMessages.length,
          implementationQueue: cancelledQueue.length,
        },
        reason: cancelReason,
        note: 'Phase 4 cutover: auto-implementer is permanently removed. OPENCLAW (VPS) is now the sole apex commander; implementation work flows through the bridge contract + agent_work_queue.',
      });
    } catch (error: any) {
      console.error('[SENTINEL] kill-all failed:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/handoffs/sweep', adminOnly, async (_req: Request, res: Response) => {
    try {
      const result = await sweepOverdueHandoffs();
      res.json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/handoffs/backfill', adminOnly, async (req: Request, res: Response) => {
    try {
      const lookbackDays = req.query.lookbackDays
        ? Math.min(Math.max(Number(req.query.lookbackDays) || 30, 1), 365)
        : 30;
      const result = await backfillMuseHandoffs(lookbackDays);
      res.json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/tasks/:taskId/verify', adminOnly, async (req: Request, res: Response) => {
    try {
      const { evidenceUrl, notes } = req.body;
      const verified = await orchestrator.verifyTaskEvidence(req.params.taskId, evidenceUrl, notes);
      res.json({ verified, message: verified ? 'Evidence verified' : 'Evidence verification failed' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/cross-division', adminOnly, async (req: Request, res: Response) => {
    try {
      const { fromDivision, toDivision, title, description, priority } = req.body;
      if (!fromDivision || !toDivision || !title || !description) {
        return res.status(400).json({ error: 'fromDivision, toDivision, title, and description are required' });
      }
      const task = await orchestrator.createCrossDivisionTask({
        fromDivision,
        toDivision,
        title,
        description,
        priority,
      });
      res.json(task);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/agent/:agentId/query', adminOnly, async (req: Request, res: Response) => {
    try {
      const { query, context } = req.body;
      if (!query) {
        return res.status(400).json({ error: 'query is required' });
      }
      const result = await orchestrator.routeToAIModel(req.params.agentId, query, context);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/contract-review', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { isReviewInProgress, initiateContractReview } = await import('./services/contract-review');
      if (isReviewInProgress()) {
        return res.status(409).json({ error: 'A contract review is already in progress' });
      }
      const reviewPromise = initiateContractReview();
      res.json({ status: 'initiated', message: 'Contract V4 legal review initiated. SENTINEL coordinating JURIS, LEXICON, AEGIS, SCRIBE.' });
      reviewPromise.catch(err => console.error('[SENTINEL] Contract review error:', err));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/contract-review', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { getLatestReview, isReviewInProgress } = await import('./services/contract-review');
      const review = await getLatestReview();
      res.json({
        review,
        inProgress: isReviewInProgress(),
        available: review !== null
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/system/update', adminOnly, async (req: Request, res: Response) => {
    try {
      const { notes } = req.body;
      const success = await orchestrator.triggerSystemUpdate('SENTINEL', notes || 'Manual verification and update via dashboard.');

      if (success) {
        res.json({ message: "Overseer deployment initiated. The matrix is reloading." });
      } else {
        res.status(500).json({ error: "Failed to initiate update sequence." });
      }
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- UI Refactor Proposals ---

  app.get('/api/sentinel/ui-proposals', adminOnly, async (_req: Request, res: Response) => {
    try {
      const proposals = await storage.getUiRefactorProposals();
      res.json({ proposals, count: proposals.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/ui-proposals/:id/approve', adminOnly, async (req: Request, res: Response) => {
    try {
      const proposal = await storage.getUiRefactorProposal(req.params.id);
      if (!proposal) {
        return res.status(404).json({ error: 'Proposal not found' });
      }
      if (proposal.status !== 'pending') {
        return res.status(400).json({ error: `Proposal already ${proposal.status}` });
      }

      const { implementationQueue } = await import('@shared/schema');
      const { db } = await import('./db');
      const { sendToTrustee } = await import('./services/agent-trustee-compat');

      const descriptionParts = (proposal.description || '').toLowerCase();
      let changeType: 'ui' | 'api' | 'schema' | 'content' | 'config' | 'other' = 'other';
      if (descriptionParts.includes('ui') || descriptionParts.includes('component') || descriptionParts.includes('page')) changeType = 'ui';
      else if (descriptionParts.includes('api') || descriptionParts.includes('endpoint')) changeType = 'api';
      else if (descriptionParts.includes('schema') || descriptionParts.includes('table') || descriptionParts.includes('column')) changeType = 'schema';
      else if (descriptionParts.includes('content') || descriptionParts.includes('copy') || descriptionParts.includes('text')) changeType = 'content';

      const priorityMatch = (proposal.description || '').match(/\[(high|medium|low)\]/i);
      const priority = priorityMatch ? priorityMatch[1].toLowerCase() : 'medium';

      const [queueItem] = await db.insert(implementationQueue).values({
        sourceType: 'proposal',
        sourceId: proposal.id,
        targetComponent: proposal.targetFile,
        changeType: changeType,
        priority: priority,
        description: `${proposal.description}\n\nProposed change:\n${(proposal.proposedDiff || '').substring(0, 5000)}`,
        sourceAgentId: proposal.agentId,
        status: 'queued',
      }).returning();

      const updated = await storage.updateUiRefactorProposal(req.params.id, { status: 'approved' });

      try {
        await sendToTrustee('SENTINEL',
          `Approved proposal queued for Replit implementation:\n` +
          `Target: ${proposal.targetFile}\n` +
          `Type: ${changeType} | Priority: ${priority}\n` +
          `Agent: ${proposal.agentId}\n` +
          `Queue ID: ${queueItem.id}`,
          'high'
        );
      } catch (notifyErr) {
        console.error('[SENTINEL] OpenClaw notification failed (non-blocking):', notifyErr);
      }

      res.json({ success: true, proposal: updated, queueItemId: queueItem.id, message: 'Queued for Replit implementation (no filesystem write)' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/ui-proposals/:id/reject', adminOnly, async (req: Request, res: Response) => {
    try {
      const updated = await storage.updateUiRefactorProposal(req.params.id, { status: 'rejected' });
      if (!updated) {
        return res.status(404).json({ error: 'Proposal not found' });
      }
      res.json({ success: true, proposal: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/ui-proposals/:id/revise', adminOnly, async (req: Request, res: Response) => {
    try {
      const { feedback } = req.body;
      const proposal = await storage.getUiRefactorProposal(req.params.id);

      if (!proposal) {
        return res.status(404).json({ error: 'Proposal not found' });
      }

      // Instead of changing status immediately to pending again, we reject this specific version 
      // and spawn a new task. Or we can just leave it as rejected.
      // Easiest is to update the description with feedback and keep it 'pending' to trigger the agent again.
      // But in this implementation, we will assign a new task to the agent with the feedback.

      await orchestrator.assignTask({
        agentId: proposal.agentId,
        title: `Revise UI Proposal for ${proposal.targetFile}`,
        description: `The Trustee requested revisions on your previous proposal.\nFeedback: ${feedback || 'Please improve the design and resubmit.'}\nMake sure to use the ui-ux-pro-max and frontend-design skills to generate a premium mockup before proposing final code.`,
        priority: 2,
        assignedBy: 'TRUSTEE'
      });

      const updated = await storage.updateUiRefactorProposal(req.params.id, {
        status: 'rejected',
        description: `Rejected for revision. Feedback: ${feedback}`
      });

      res.json({ success: true, proposal: updated, message: 'Revision task assigned to agent.' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Agent Task Management (DLQ & Retries) ---
  app.post('/api/agent-tasks/:id/retry', adminOnly, async (req: Request, res: Response) => {
    try {
      const task = await storage.getAgentTask(req.params.id);
      if (!task) return res.status(404).json({ error: 'Task not found' });

      const updated = await storage.updateAgentTask(task.id, {
        status: 'pending',
        progress: 0,
        retryCount: 0, // Reset retry count for a fresh start
        errorLog: null
      });
      res.json({ success: true, task: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/agent-tasks/:id/reassign', adminOnly, async (req: Request, res: Response) => {
    try {
      const { newAgentId } = req.body;
      if (!newAgentId) return res.status(400).json({ error: 'newAgentId is required' });

      const task = await storage.getAgentTask(req.params.id);
      if (!task) return res.status(404).json({ error: 'Task not found' });

      const updated = await storage.updateAgentTask(task.id, {
        agentId: newAgentId.toUpperCase(),
        status: 'pending',
        progress: 0,
        retryCount: 0,
        errorLog: null
      });
      res.json({ success: true, task: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Archive a single agent task (Trustee/Admin). Used by the DLQ
  // "Resolve & Archive" button to clear stale failed/blocked rows from view
  // without losing audit history.
  app.post('/api/agent-tasks/:id/archive', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const task = await storage.getAgentTask(req.params.id);
      if (!task) return res.status(404).json({ error: 'Task not found' });

      const reason = (req.body && typeof req.body.reason === 'string') ? req.body.reason.trim() : '';
      const stamp = `[ARCHIVED ${new Date().toISOString()}]${reason ? ` ${reason}` : ''}`;
      const updated = await storage.updateAgentTask(task.id, {
        status: 'archived',
        progress: 100,
        errorLog: task.errorLog ? `${task.errorLog}\n${stamp}` : stamp,
      });
      res.json({ success: true, task: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Bulk purge of stale agent tasks. Default policy:
  //   - failed > 30 days old           → archived
  //   - blocked > 7 days old (no log)  → cancelled (stale-blocked, no reason)
  //   - failed with [DEDUP] errorLog   → cancelled (legacy dedup writes)
  // Returns counts so the trustee dashboard can confirm what changed.
  app.post('/api/admin/agent-tasks/purge-stale', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const all = await storage.getAllAgentTasks();
      const now = Date.now();
      const SEVEN_D = 7 * 24 * 60 * 60 * 1000;
      const THIRTY_D = 30 * 24 * 60 * 60 * 1000;

      let archivedFailed = 0;
      let cancelledStaleBlocked = 0;
      let cancelledLegacyDedup = 0;

      for (const t of all) {
        const updatedAt = new Date(t.updatedAt || t.createdAt || new Date()).getTime();
        const age = now - updatedAt;

        const log = t.errorLog || '';
        const looksLikeLegacyDedup =
          log.includes('[DEDUP]') ||
          /duplicate daily detected/i.test(log) ||
          /Cancelled\s+—\s+duplicate/i.test(log);
        if (t.status === 'failed' && looksLikeLegacyDedup) {
          await storage.updateAgentTask(t.id, {
            status: 'cancelled',
            errorLog: `${log}\n[PURGE-STALE ${new Date().toISOString()}] reclassified legacy dedup as cancelled`,
          });
          cancelledLegacyDedup++;
          continue;
        }

        if (t.status === 'failed' && age > THIRTY_D) {
          const stamp = `[PURGE-STALE ${new Date().toISOString()}] auto-archived (>30d old)`;
          await storage.updateAgentTask(t.id, {
            status: 'archived',
            errorLog: t.errorLog ? `${t.errorLog}\n${stamp}` : stamp,
          });
          archivedFailed++;
          continue;
        }

        if (t.status === 'blocked' && age > SEVEN_D && !t.errorLog) {
          const stamp = `[PURGE-STALE ${new Date().toISOString()}] cancelled (>7d blocked with no reason recorded)`;
          await storage.updateAgentTask(t.id, {
            status: 'cancelled',
            errorLog: stamp,
          });
          cancelledStaleBlocked++;
        }
      }

      res.json({
        success: true,
        archivedFailed,
        cancelledStaleBlocked,
        cancelledLegacyDedup,
        total: archivedFailed + cancelledStaleBlocked + cancelledLegacyDedup,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/admin/clean-duplicate-tasks', adminOnly, async (_req: Request, res: Response) => {
    try {
      const allTasks = await storage.getAllAgentTasks();
      const seen = new Map<string, string>();
      const duplicateIds: string[] = [];

      for (const task of allTasks) {
        if (task.status !== 'pending' && task.status !== 'in_progress') continue;

        const key = `${task.agentId.toLowerCase()}::${(task.title || '').toLowerCase().trim()}`;
        if (seen.has(key)) {
          duplicateIds.push(task.id);
        } else {
          seen.set(key, task.id);
        }
      }

      for (const id of duplicateIds) {
        await storage.updateAgentTask(id, {
          status: 'cancelled',
          errorLog: `[DEDUP] Cancelled as duplicate at ${new Date().toISOString()}`,
        });
      }

      res.json({
        success: true,
        duplicatesFound: duplicateIds.length,
        duplicateIds,
        message: `Cancelled ${duplicateIds.length} duplicate tasks`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- AI Model Evaluations (HuggingFace) ---
  app.get('/api/sentinel/agent-evaluations', adminOnly, async (req: Request, res: Response) => {
    try {
      const evaluations = await storage.getAiModelEvaluations(req.query.status as string);
      res.json({ evaluations, count: evaluations.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/agent-evaluations/:id/approve', adminOnly, async (req: Request, res: Response) => {
    try {
      const evaluation = await storage.getAiModelEvaluation(Number(req.params.id));
      if (!evaluation) {
        return res.status(404).json({ error: 'Evaluation not found' });
      }

      const updated = await storage.updateAiModelEvaluation(Number(req.params.id), { status: 'approved', reviewedAt: new Date() });

      // Notify the Sentinel Agent network that a new model was hot-swapped
      await orchestrator.assignTask({
        agentId: 'SENTINEL',
        title: `HuggingFace Model Upgrade: ${evaluation.modelId}`,
        description: `The Trustee has approved the hot-swap to ${evaluation.modelId} for ${evaluation.category}. Please update the global model registry.`,
        priority: 1,
        assignedBy: 'SYSTEM'
      });

      res.json({ success: true, evaluation: updated, message: 'Model approved and Sentinel notified.' });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/agent-evaluations/:id/reject', adminOnly, async (req: Request, res: Response) => {
    try {
      const updated = await storage.updateAiModelEvaluation(Number(req.params.id), { status: 'rejected', reviewedAt: new Date() });
      if (!updated) {
        return res.status(404).json({ error: 'Evaluation not found' });
      }
      res.json({ success: true, evaluation: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });


  app.get('/api/sentinel/implementation-status', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { implementedOutputs } = await import('@shared/schema');
      const { desc } = await import('drizzle-orm');
      const { db } = await import('./db');
      const outputs = await db.select().from(implementedOutputs)
        .orderBy(desc(implementedOutputs.createdAt))
        .limit(100);

      const statusCounts = {
        pending_review: 0,
        deployed_successfully: 0,
        deployment_failed: 0,
        rolled_back: 0,
        ignored: 0,
      };
      for (const o of outputs) {
        if (o.status && statusCounts.hasOwnProperty(o.status)) {
          statusCounts[o.status as keyof typeof statusCounts]++;
        }
      }

      res.json({
        outputs,
        count: outputs.length,
        statusCounts,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/auto-implementer/run', adminOnly, async (_req: Request, res: Response) => {
    res.status(410).json({
      retired: true,
      replacedBy: 'OPENCLAW implementation pipeline (VPS)',
      message: 'Phase 4 cutover — in-process Auto-Implementer trigger removed.',
    });
  });

  // Phase 4: implementation-worker + auto-implementer modules deleted.
  // OPENCLAW now owns the implementation pipeline on the VPS. These
  // endpoints return retired stubs for dashboard compatibility.
  const IMPL_RETIRED = {
    retired: true,
    replacedBy: 'OPENCLAW implementation pipeline (VPS)',
    message: 'Phase 4 cutover — in-process implementation worker removed.',
  } as const;
  app.post('/api/sentinel/implementation-worker/run', adminOnly, async (_req: Request, res: Response) => {
    res.status(410).json(IMPL_RETIRED);
  });
  app.get('/api/sentinel/implementation-worker/health', adminOnly, async (_req: Request, res: Response) => {
    res.json({ ...IMPL_RETIRED, awaitingHumanReview: 0 });
  });
  app.post('/api/sentinel/implementation-worker/renotify/:id', adminOnly, async (_req: Request, res: Response) => {
    res.status(410).json(IMPL_RETIRED);
  });
  app.get('/api/sentinel/auto-implementer/health', adminOnly, async (_req: Request, res: Response) => {
    try {
      res.json({ ...IMPL_RETIRED, healthy: true, oauthConfigured: false, missingSecrets: [], driveHealth: null });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/pending-implementations', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { implementedOutputs, uiRefactorProposals, agentTasks } = await import('@shared/schema');
      const { desc, eq, sql, and, like } = await import('drizzle-orm');
      const { db } = await import('./db');

      const pendingOutputs = await db.select().from(implementedOutputs)
        .where(eq(implementedOutputs.status, 'pending_review'))
        .orderBy(desc(implementedOutputs.createdAt))
        .limit(200);

      const pendingProposals = await db.select().from(uiRefactorProposals)
        .where(eq(uiRefactorProposals.status, 'pending'))
        .orderBy(desc(uiRefactorProposals.createdAt))
        .limit(200);

      const implementTasks = await db.select().from(agentTasks)
        .where(
          and(
            eq(agentTasks.agentId, 'daedalus'),
            like(agentTasks.title, '%[IMPLEMENT]%')
          )
        )
        .orderBy(desc(agentTasks.createdAt))
        .limit(100);

      const rubberStamped = implementTasks.filter(t =>
        t.status === 'completed' &&
        t.completedAt && t.createdAt &&
        (new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime()) < 15 * 60 * 1000
      );

      const statusCounts = await db.execute(sql`
        SELECT status, COUNT(*) as count FROM implemented_outputs GROUP BY status
      `);

      res.json({
        pendingOutputs: {
          items: pendingOutputs,
          total: pendingOutputs.length,
        },
        pendingProposals: {
          items: pendingProposals,
          total: pendingProposals.length,
        },
        implementTasks: {
          total: implementTasks.length,
          rubberStamped: rubberStamped.length,
          byStatus: {
            completed: implementTasks.filter(t => t.status === 'completed').length,
            in_progress: implementTasks.filter(t => t.status === 'in_progress').length,
            pending: implementTasks.filter(t => t.status === 'pending').length,
            needs_retry: implementTasks.filter(t => t.status === 'needs_retry').length,
          }
        },
        outputStatusCounts: statusCounts.rows,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Trustee Activity View: per-agent rollup over the last N days. Surfaces
  // tasks created/completed, evidence verification rate, and cross-division
  // coordination so the Trustee can see — at a glance — which agents are
  // genuinely working vs. dormant.
  app.get('/api/sentinel/trustee-activity', adminOnly, async (req: Request, res: Response) => {
    try {
      const { sql } = await import('drizzle-orm');
      const { db } = await import('./db');
      const days = Math.max(1, Math.min(30, parseInt(String(req.query.days || '7'), 10) || 7));

      const perAgent = await db.execute(sql`
        SELECT
          agent_id,
          division,
          COUNT(*) FILTER (WHERE created_at > NOW() - (${days} || ' days')::interval) AS created_recent,
          COUNT(*) FILTER (WHERE status = 'completed' AND completed_at > NOW() - (${days} || ' days')::interval) AS completed_recent,
          COUNT(*) FILTER (WHERE evidence_verified = true AND completed_at > NOW() - (${days} || ' days')::interval) AS evidence_verified_recent,
          COUNT(*) FILTER (WHERE status IN ('pending','in_progress','blocked','needs_retry')) AS open_now,
          COUNT(*) FILTER (WHERE status = 'failed' AND updated_at > NOW() - (${days} || ' days')::interval) AS failed_recent,
          MAX(updated_at) AS last_activity_at
        FROM agent_tasks
        GROUP BY agent_id, division
        ORDER BY last_activity_at DESC NULLS LAST
      `);

      const crossDiv = await db.execute(sql`
        SELECT
          cross_division_from AS source_agent,
          cross_division_to   AS target_agent,
          COUNT(*) AS request_count,
          MAX(created_at) AS last_request_at
        FROM agent_tasks
        WHERE cross_division_from IS NOT NULL
          AND cross_division_to   IS NOT NULL
          AND created_at > NOW() - (${days} || ' days')::interval
        GROUP BY cross_division_from, cross_division_to
        ORDER BY request_count DESC
      `);

      const totals = await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE created_at > NOW() - (${days} || ' days')::interval) AS tasks_created,
          COUNT(*) FILTER (WHERE status = 'completed' AND completed_at > NOW() - (${days} || ' days')::interval) AS tasks_completed,
          COUNT(*) FILTER (WHERE evidence_verified = true AND completed_at > NOW() - (${days} || ' days')::interval) AS evidence_verified,
          COUNT(*) FILTER (WHERE cross_division_from IS NOT NULL AND created_at > NOW() - (${days} || ' days')::interval) AS cross_division
        FROM agent_tasks
      `);

      // Per-division per-day breakdown — surfaces which divisions are
      // generating work each day (a key health signal beyond per-agent rollups).
      const perDivisionPerDay = await db.execute(sql`
        SELECT
          division,
          DATE(created_at) AS day,
          COUNT(*) AS created,
          COUNT(*) FILTER (WHERE status = 'completed') AS completed
        FROM agent_tasks
        WHERE created_at > NOW() - (${days} || ' days')::interval
        GROUP BY division, DATE(created_at)
        ORDER BY day DESC, division ASC
      `);

      // Title-diff vs yesterday — compares NORMALIZED title stems (date suffix
      // stripped) so legitimate daily date stamping doesn't mask genuine
      // stale rotations.
      const titleDiff = await db.execute(sql`
        WITH today_titles AS (
          SELECT DISTINCT
            agent_id,
            title,
            TRIM(REGEXP_REPLACE(title, '\\s*\\(\\d{4}-\\d{2}-\\d{2}\\)\\s*$', '')) AS title_stem
          FROM agent_tasks
          WHERE DATE(created_at) = CURRENT_DATE
        ),
        yesterday_stems AS (
          SELECT DISTINCT
            agent_id,
            TRIM(REGEXP_REPLACE(title, '\\s*\\(\\d{4}-\\d{2}-\\d{2}\\)\\s*$', '')) AS title_stem
          FROM agent_tasks
          WHERE DATE(created_at) = CURRENT_DATE - INTERVAL '1 day'
        )
        SELECT
          t.agent_id,
          t.title,
          t.title_stem,
          CASE WHEN y.title_stem IS NOT NULL THEN true ELSE false END AS same_as_yesterday
        FROM today_titles t
        LEFT JOIN yesterday_stems y
          ON y.agent_id = t.agent_id AND y.title_stem = t.title_stem
        ORDER BY same_as_yesterday DESC, t.agent_id ASC
      `);

      res.json({
        days,
        totals: totals.rows[0] || {},
        perAgent: perAgent.rows,
        crossDivision: crossDiv.rows,
        perDivisionPerDay: perDivisionPerDay.rows,
        titleDiff: titleDiff.rows,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/pending-implementations/:id/review', adminOnly, async (req: Request, res: Response) => {
    try {
      const { implementedOutputs, implementationQueue } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      const { db } = await import('./db');
      const { sendToTrustee } = await import('./services/agent-trustee-compat');
      const { action } = req.body;
      const { id } = req.params;

      if (!['approve', 'reject', 'archive'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action. Use: approve, reject, archive' });
      }

      const statusMap: Record<string, string> = {
        approve: 'deployed_successfully',
        reject: 'deployment_failed',
        archive: 'ignored',
      };

      const [output] = await db.select().from(implementedOutputs).where(eq(implementedOutputs.id, id)).limit(1);

      await db.update(implementedOutputs).set({
        status: statusMap[action] as any,
        reviewedBy: 'trustee',
        updatedAt: new Date(),
      }).where(eq(implementedOutputs.id, id));

      let queueItemId: string | null = null;
      if (action === 'approve' && output) {
        const categoryLower = (output.category || '').toLowerCase();
        let changeType: 'ui' | 'api' | 'schema' | 'content' | 'config' | 'other' = 'other';
        if (['code', 'ui', 'frontend'].some(k => categoryLower.includes(k))) changeType = 'ui';
        else if (categoryLower.includes('api') || categoryLower.includes('backend')) changeType = 'api';
        else if (categoryLower.includes('schema') || categoryLower.includes('database')) changeType = 'schema';
        else if (['copy', 'marketing', 'content'].some(k => categoryLower.includes(k))) changeType = 'content';
        else if (categoryLower.includes('config')) changeType = 'config';

        const [queueItem] = await db.insert(implementationQueue).values({
          sourceType: 'output',
          sourceId: output.id,
          targetComponent: output.targetPath || output.fileName,
          changeType: changeType,
          priority: 'medium',
          description: `Approved output from ${output.agentId}: ${output.fileName}\nCategory: ${output.category}\nDrive File: ${output.driveFileId}`,
          sourceAgentId: output.agentId,
          sourceDriveFileId: output.driveFileId,
          status: 'queued',
        }).returning();
        queueItemId = queueItem.id;

        try {
          await sendToTrustee('SENTINEL',
            `Output approved and queued for Replit implementation:\n` +
            `File: ${output.fileName}\n` +
            `Agent: ${output.agentId} | Type: ${changeType}\n` +
            `Queue ID: ${queueItem.id}\n` +
            `Open Replit to implement this change.`,
            'high'
          );
        } catch (notifyErr) {
          console.error('[SENTINEL] OpenClaw notification failed (non-blocking):', notifyErr);
        }
      }

      res.json({ success: true, newStatus: statusMap[action], queueItemId });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/pending-implementations/bulk-review', adminOnly, async (req: Request, res: Response) => {
    try {
      const { implementedOutputs } = await import('@shared/schema');
      const { inArray } = await import('drizzle-orm');
      const { db } = await import('./db');
      const { ids, action } = req.body;

      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: 'ids must be a non-empty array' });
      }
      if (!['approve', 'reject', 'archive'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action. Use: approve, reject, archive' });
      }

      const statusMap: Record<string, string> = {
        approve: 'deployed_successfully',
        reject: 'deployment_failed',
        archive: 'ignored',
      };

      await db.update(implementedOutputs).set({
        status: statusMap[action] as any,
        reviewedBy: 'trustee',
        updatedAt: new Date(),
      }).where(inArray(implementedOutputs.id, ids));

      res.json({ success: true, updated: ids.length, newStatus: statusMap[action] });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/proposals/:id/review', adminOnly, async (req: Request, res: Response) => {
    try {
      const { uiRefactorProposals } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      const { db } = await import('./db');
      const { action } = req.body;
      const { id } = req.params;

      if (!['approved', 'rejected'].includes(action)) {
        return res.status(400).json({ error: 'Invalid action. Use: approved, rejected' });
      }

      await db.update(uiRefactorProposals).set({
        status: action as any,
      }).where(eq(uiRefactorProposals.id, id));

      res.json({ success: true, newStatus: action });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ──────────────────────────────────────────────────────────────────────
  // Auto-Implementer Proposal Queue (task-368)
  // The auto-implementer no longer mutates active prompts on its own —
  // changes land here as `pending` proposals until a Trustee approves them.
  // ──────────────────────────────────────────────────────────────────────
  app.get('/api/sentinel/agent-proposals', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { agentProposals } = await import('@shared/schema');
      const { desc, eq } = await import('drizzle-orm');
      const status = (req.query.status as string) || 'pending';
      const rows = await db.select().from(agentProposals)
        .where(eq(agentProposals.status, status as any))
        .orderBy(desc(agentProposals.createdAt))
        .limit(200);
      res.json({ items: rows, total: rows.length, status });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/agent-proposals/:id', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { getProposal } = await import('./services/agent-proposals');
      const row = await getProposal(req.params.id);
      if (!row) return res.status(404).json({ error: 'Proposal not found' });
      res.json(row);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/agent-proposals/:id/approve', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { approveProposal } = await import('./services/agent-proposals');
      const approver = (req as any).session?.user?.email || (req as any).session?.user?.id || 'trustee';
      const result = await approveProposal(req.params.id, String(approver));
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json({ success: true, appliedAt: result.appliedAt });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/agent-proposals/:id/reject', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { rejectProposal } = await import('./services/agent-proposals');
      const reason = String((req.body && req.body.reason) || '').trim();
      if (!reason) return res.status(400).json({ error: 'A one-line rejection reason is required.' });
      const rejector = (req as any).session?.user?.email || (req as any).session?.user?.id || 'trustee';
      const result = await rejectProposal(req.params.id, String(rejector), reason);
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Manual trigger — useful for ops / smoke tests. Idempotent: the digest
  // is suppressed when there are no pending proposals.
  app.post('/api/sentinel/agent-proposals/digest-now', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const { sendDailyDigest } = await import('./services/agent-proposals');
      const out = await sendDailyDigest();
      res.json(out);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/flag-rubber-stamped', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { agentTasks } = await import('@shared/schema');
      const { eq, and, like, sql } = await import('drizzle-orm');
      const { db } = await import('./db');

      const result = await db.execute(sql`
        UPDATE agent_tasks 
        SET status = 'needs_retry',
            evidence_notes = 'FLAGGED: Auto-completed without real implementation — requires audit',
            updated_at = NOW()
        WHERE agent_id = 'daedalus'
          AND title LIKE '%[IMPLEMENT]%'
          AND status = 'completed'
          AND completed_at IS NOT NULL
          AND created_at IS NOT NULL
          AND (EXTRACT(EPOCH FROM (completed_at - created_at))) < 900
      `);

      const count = (result as any).rowCount || 0;
      console.log(`[SENTINEL] Flagged ${count} rubber-stamped IMPLEMENT tasks for audit`);

      res.json({ success: true, flagged: count, message: `${count} rubber-stamped tasks flagged for audit` });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/implementation-queue', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { implementationQueue } = await import('@shared/schema');
      const { desc, eq, sql } = await import('drizzle-orm');
      const { db } = await import('./db');

      const items = await db.select().from(implementationQueue)
        .orderBy(desc(implementationQueue.createdAt))
        .limit(200);

      const statusCounts = await db.execute(sql`
        SELECT status, COUNT(*) as count FROM implementation_queue GROUP BY status
      `);

      const needsRepublish = items.filter(i => i.status === 'implemented' && !i.deployedAt);

      res.json({
        items,
        total: items.length,
        statusCounts: statusCounts.rows,
        needsRepublish: needsRepublish.length,
        lastImplementedAt: needsRepublish.length > 0
          ? needsRepublish.reduce((latest, i) => {
              const t = i.implementedAt ? new Date(i.implementedAt).getTime() : 0;
              return t > latest ? t : latest;
            }, 0)
          : null,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/implementation-queue/:id/status', adminOnly, async (req: Request, res: Response) => {
    try {
      const { implementationQueue } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      const { db } = await import('./db');
      const { sendToTrustee } = await import('./services/agent-trustee-compat');
      const { id } = req.params;
      const { status } = req.body;

      if (!['in_progress', 'implemented', 'deployed', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status. Use: in_progress, implemented, deployed, cancelled' });
      }

      const updateData: Record<string, any> = {
        status,
        updatedAt: new Date(),
      };

      if (status === 'implemented') {
        updateData.implementedAt = new Date();
        updateData.implementedBy = 'replit-agent';
      }
      if (status === 'deployed') {
        updateData.deployedAt = new Date();
      }

      const [updated] = await db.update(implementationQueue).set(updateData)
        .where(eq(implementationQueue.id, id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Queue item not found' });
      }

      try {
        if (status === "implemented") {
          await sendToTrustee("SENTINEL",
            `Implementation complete — needs republish:\n` +
            `Target: ${updated.targetComponent}\n` +
            `Type: ${updated.changeType} | Priority: ${updated.priority}\n` +
            `Agent source: ${updated.sourceAgentId || "N/A"}\n` +
            `Please republish the app to deploy this change.`,
            "urgent"
          );
        }

        if (status === "deployed") {
          await sendToTrustee("SENTINEL",
            `Change deployed successfully:\n` +
            `Target: ${updated.targetComponent}\n` +
            `Type: ${updated.changeType}\n` +
            `Implemented and deployed at ${new Date().toISOString()}`,
            "normal"
          );
        }
      } catch (notifyErr) {
        console.error("[SENTINEL] OpenClaw notification failed (non-blocking):", notifyErr);
      }

      res.json({ success: true, item: updated });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/implementation-queue/mark-all-deployed', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { implementationQueue } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      const { db } = await import('./db');
      const { sendToTrustee } = await import('./services/agent-trustee-compat');

      const result = await db.update(implementationQueue).set({
        status: 'deployed',
        deployedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(implementationQueue.status, 'implemented'))
        .returning();

      if (result.length > 0) {
      try {
        await sendToTrustee('SENTINEL',
          `${result.length} change(s) marked as deployed after republish.\n` +
          result.map(r => `  - ${r.targetComponent} (${r.changeType})`).join('\n'),
          'normal'
        );
      } catch (notifyErr) {
        console.error('[SENTINEL] OpenClaw notification failed (non-blocking):', notifyErr);
      }
      }

      res.json({ success: true, deployed: result.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/network-health', adminOnly, async (_req: Request, res: Response) => {
    try {
      const healthReport = await orchestrator.getAgentHealthReport();
      const providers = validateProviderCredentials();

      const summary = {
        operational: healthReport.filter(a => a.operationalState === 'operational').length,
        degraded: healthReport.filter(a => a.operationalState === 'degraded').length,
        offline: healthReport.filter(a => a.operationalState === 'offline').length,
        total: healthReport.length,
      };

      const byDivision: Record<string, { operational: number; degraded: number; offline: number; agents: string[] }> = {};
      for (const agent of healthReport) {
        if (!byDivision[agent.division]) {
          byDivision[agent.division] = { operational: 0, degraded: 0, offline: 0, agents: [] };
        }
        byDivision[agent.division][agent.operationalState]++;
        byDivision[agent.division].agents.push(agent.agentId);
      }

      const browserUseAgents = {
        rupaHealth: {
          agentId: 'DR-TRIAGE',
          credentialsConfigured: !!(process.env.RUPA_USERNAME && process.env.RUPA_PASSWORD),
          status: (process.env.RUPA_USERNAME && process.env.RUPA_PASSWORD) ? 'ready' : 'missing RUPA_USERNAME/RUPA_PASSWORD',
        },
      };

      res.json({
        timestamp: new Date().toISOString(),
        summary,
        providers,
        browserUseAgents,
        byDivision,
        agents: healthReport,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Canva routes removed. PIXEL now runs on pixel-image-agent (Gemini
  // Imagen primary, OpenAI gpt-image-1 fallback). Use /api/sentinel/pixel/*
  // for status, reset, and trigger.

  // Admin-only PIXEL reset. Clears any legacy CANVA_AGENT circuit-breaker
  // rows (from the deprecated Playwright/Canva path) and re-runs the
  // Gemini-image probe so PIXEL becomes immediately dispatchable again.
  app.post('/api/sentinel/pixel/reset', adminOnly, async (_req: Request, res: Response) => {
    try {
      const { db } = await import('./db');
      const { agentCircuitBreaker } = await import('@shared/schema');
      const { eq } = await import('drizzle-orm');
      const now = new Date();
      await db
        .update(agentCircuitBreaker)
        .set({ consecutiveFailures: 0, state: 'closed', pausedAt: null, pausedUntil: null, halfOpenSuccesses: 0, lastTripReason: null, updatedAt: now })
        .where(eq(agentCircuitBreaker.agentId, 'CANVA_AGENT'));

      const { invalidateProbeCache, runProviderProbes } = await import('./services/agent-self-test');
      invalidateProbeCache();
      const probes = await runProviderProbes({ force: true });
      const { getPixelStatus } = await import('./services/pixel-image-agent');
      const pixel = getPixelStatus();
      _cachedAgentHealth = null;

      res.json({
        ok: true,
        message: 'CANVA_AGENT circuit breaker cleared and Gemini image probe re-run.',
        pixel,
        geminiProbe: probes.gemini,
        timestamp: now.toISOString(),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Dedicated PIXEL design task trigger with explicit prerequisite validation
  app.post('/api/sentinel/pixel/trigger', adminOnly, async (req: Request, res: Response) => {
    try {
      const { prompt, title, description, priority, skipPrerequisiteCheck } = req.body;

      if (!prompt && !description) {
        return res.status(400).json({
          error: 'Either "prompt" or "description" is required',
          example: { prompt: 'Create a logo for FFPMA healing brand', title: 'FFPMA Logo Design' },
        });
      }

      // PIXEL runs on Gemini image generation (pixel-image-agent),
      // not Canva. Validate Gemini readiness instead.
      const { getPixelStatus } = await import('./services/pixel-image-agent');
      const pixelStatus = getPixelStatus();
      const prerequisites = {
        provider: pixelStatus.provider,
        model: pixelStatus.model,
        ready: pixelStatus.available,
        error: pixelStatus.available ? null : pixelStatus.reason,
      };

      if (!pixelStatus.available && !skipPrerequisiteCheck) {
        return res.status(503).json({
          error: 'PIXEL prerequisites not met. Task not created.',
          prerequisites,
          hint: 'Set GEMINI_API_KEY (or AI_INTEGRATIONS_GEMINI_API_KEY) to enable PIXEL image generation.',
          bypass: 'Pass "skipPrerequisiteCheck": true to queue the task anyway (it will fail at execution time with a clear error).',
        });
      }

      const taskTitle = title || (prompt ? `PIXEL Design: ${prompt.substring(0, 60)}` : 'PIXEL Design Task');
      const taskDescription = description || prompt;

      const task = await storage.createAgentTask({
        agentId: 'PIXEL',
        division: 'marketing',
        title: taskTitle,
        description: taskDescription,
        status: 'pending',
        priority: priority ?? 2,
      });

      console.log(`[PIXEL-TRIGGER] Created task ${task.id}: "${taskTitle}"`);

      if (!pixelStatus.available && skipPrerequisiteCheck) {
        const errorNote = `[PREREQUISITE CHECK SKIPPED: ${pixelStatus.reason}. Task will fail at execution unless GEMINI_API_KEY is configured.]`;
        await storage.updateAgentTask(task.id, {
          description: `${taskDescription}\n\n${errorNote}`,
        });
      }

      // Immediately dispatch to agent executor (non-blocking)
      executeAgentTask(task.id).then((result) => {
        if (result.success) {
          console.log(`[PIXEL-TRIGGER] Task ${task.id} succeeded. Output: ${result.outputUrl}`);
        } else {
          console.error(`[PIXEL-TRIGGER] Task ${task.id} failed: ${result.error}`);
        }
      }).catch((err) => {
        console.error(`[PIXEL-TRIGGER] Task ${task.id} executor error: ${err.message}`);
      });

      // When skipPrerequisiteCheck was used with an unavailable agent, use 'dispatched_with_warnings'
      // to distinguish from a clean dispatch (all prerequisites met)
      const responseStatus = pixelStatus.available
        ? 'dispatched'
        : (skipPrerequisiteCheck ? 'dispatched_with_warnings' : 'queued_with_warnings');

      res.status(202).json({
        taskId: task.id,
        agentId: 'PIXEL',
        service: 'pixel-image-agent',
        status: responseStatus,
        message: `PIXEL task dispatched. Poll status at GET /api/sentinel/tasks/${task.id}`,
        prerequisites,
        pollUrl: `/api/sentinel/tasks/${task.id}`,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Canva OAuth removed entirely (Canva integration retired — see PIXEL on
  // pixel-image-agent for the replacement Gemini Imagen + OpenAI gpt-image-1
  // path).

  // ─────────── System Audit (4x/day sweep) ───────────
  app.get('/api/sentinel/audit/latest', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const { getLatestSystemAuditRun } = await import('./services/system-audit');
      const latest = await getLatestSystemAuditRun();
      res.json({ run: latest });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/audit/runs', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { listSystemAuditRuns } = await import('./services/system-audit');
      const limit = parseInt(String(req.query.limit ?? '20'), 10) || 20;
      const runs = await listSystemAuditRuns(limit);
      res.json({ runs });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/sentinel/audit/run', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const { runSystemAudit } = await import('./services/system-audit');
      const run = await runSystemAudit('manual');
      res.json({ status: 'ok', run });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/sentinel/audit/config', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      const { getAuditConfig } = await import('./services/audit-config');
      const config = await getAuditConfig(true);
      res.json({ config });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/sentinel/audit/config', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const { z } = await import('zod');
      const schema = z.object({
        auditIntervalHours: z.number().min(0.25).max(168).optional(),
        staleThresholdHours: z.number().min(0.25).max(720).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
      }
      const { updateAuditConfig, AuditConfigUnavailableError } = await import('./services/audit-config');
      const updatedBy = req.user?.id || 'trustee';
      try {
        const config = await updateAuditConfig({ ...parsed.data, updatedBy });
        return res.json({ config });
      } catch (innerErr: any) {
        if (innerErr instanceof AuditConfigUnavailableError) {
          return res.status(503).json({
            error: 'audit_config_unavailable',
            message: innerErr.message,
          });
        }
        throw innerErr;
      }
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ─── Task #247: Trustee Action Center ────────────────────────────────────
  // List outstanding trustee_action_required notifications across all
  // trustee/admin recipients. Powers the Action Center card on the
  // trustee dashboard.
  app.get('/api/sentinel/trustee-actions', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
      const limit = Math.min(parseInt((req.query.limit as string) || '100', 10) || 100, 200);
      const onlyUnread = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';
      const wheres: any[] = [
        eq(userNotifications.type, 'trustee_action_required'),
        gte(userNotifications.createdAt, since),
      ];
      if (onlyUnread) wheres.push(eq(userNotifications.isRead, false));
      const rows = await db.select().from(userNotifications)
        .where(and(...wheres))
        .orderBy(desc(userNotifications.createdAt))
        .limit(limit);

      // Collapse by (alertType, entity) so a fan-out across N trustees shows
      // up as one Action Center item with a recipient count.
      const groups = new Map<string, any>();
      for (const r of rows) {
        const meta: any = r.metadata ?? {};
        const key = `${meta.alertType ?? 'unknown'}|${meta.entity ?? 'global'}|${r.title}`;
        const existing = groups.get(key);
        const channels = meta.channels ?? null;
        if (!existing) {
          groups.set(key, {
            key,
            alertType: meta.alertType ?? 'unknown',
            entity: meta.entity ?? null,
            severity: meta.severity ?? 'normal',
            fromAgent: meta.fromAgent ?? null,
            title: r.title,
            message: r.message,
            firstSeen: r.createdAt,
            lastSeen: r.createdAt,
            recipients: 1,
            unread: r.isRead ? 0 : 1,
            sampleId: r.id,
            // Per-channel delivery summary persisted by notifyTrusteeAction.
            // Lets the dashboard show "telegram", "whatsapp (fallback)", or
            // "both (urgent)" badges without re-deriving from logs.
            channels,
            whatsappRowId: meta.whatsappRowId ?? null,
          });
        } else {
          existing.recipients++;
          if (!r.isRead) existing.unread++;
          if (r.createdAt && (!existing.lastSeen || r.createdAt > existing.lastSeen)) {
            existing.lastSeen = r.createdAt;
            // Always reflect the most recent fan-out's channel result.
            if (channels) existing.channels = channels;
            if (meta.whatsappRowId) existing.whatsappRowId = meta.whatsappRowId;
          }
          if (r.createdAt && (!existing.firstSeen || r.createdAt < existing.firstSeen)) existing.firstSeen = r.createdAt;
        }
      }
      const items = Array.from(groups.values()).sort((a, b) =>
        new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime()
      );
      res.json({ items, totalRows: rows.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Manual trigger: fire a test trustee alert end-to-end (dashboard +
  // Telegram + WhatsApp). Bypasses dedupe so the operator sees a fresh
  // delivery on every press.
  app.post('/api/sentinel/trustee-actions/test', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const severity = (req.body?.severity ?? 'normal') as 'low' | 'normal' | 'high' | 'urgent';
      const result = await notifyTrusteeAction({
        alertType: 'trustee_action_test',
        title: 'Test trustee alert',
        message: req.body?.message || 'This is a test fan-out across dashboard + Telegram + WhatsApp.',
        severity,
        fromAgent: 'SENTINEL',
        entity: `test:${Date.now()}`,
        bypassDedupe: true,
      });
      // Record per-channel last-test timestamps so the channel status card
      // can show "last test … ago" for each pill.
      recordChannelTest('dashboard', (result.dashboard?.created ?? 0) > 0);
      if (result.telegram?.attempted) recordChannelTest('telegram', !!result.telegram.ok);
      if (result.whatsapp?.attempted) recordChannelTest('whatsapp', !!result.whatsapp.ok);
      res.json({ ok: true, result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Aggregated channel status — what dashboard/Telegram/WhatsApp currently
  // look like to the trustee, plus when each was last test-fired.
  app.get('/api/sentinel/channels/status', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      res.json(await getChannelStatuses());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Telegram-only status — calls bot.getMe() and confirms TELEGRAM_CHAT_ID.
  app.get('/api/sentinel/telegram/status', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      res.json(await telegramChannelStatus());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Manual reconcile run.
  app.post('/api/sentinel/handoffs/reconcile', adminOnly, async (req: Request, res: Response) => {
    try {
      const lookback = Math.min(Math.max(parseInt((req.body?.lookbackDays ?? '2') as string, 10) || 2, 1), 30);
      const result = await reconcileHandoffs(lookback);
      res.json({ ok: true, result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Integrity reports
  app.get('/api/sentinel/integrity-reports', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const limit = Math.min(parseInt((req.query.limit as string) || '20', 10) || 20, 100);
      const reports = await listIntegrityReports(limit);
      res.json({ reports });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });
  app.post('/api/sentinel/integrity-reports/generate', adminOnly, async (_req: Request, res: Response) => {
    try {
      const report = await generateCrossDivisionIntegrityReport(7);
      res.json({ report });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // WhatsApp outbox visibility
  app.get('/api/sentinel/whatsapp/status', adminOrTrustee, async (_req: Request, res: Response) => {
    try {
      res.json({ status: whatsappStatus(), recent: await listRecentWhatsApp(50) });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // List recent WhatsApp outbox rows for the dashboard panel.
  app.get('/api/sentinel/whatsapp/recent', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const rawLimit = req.query.limit ? Number(req.query.limit) : 50;
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
      const rows = await listRecentWhatsApp(limit);

      // Cross-reference with trustee_action_required notifications so we
      // can flag which WhatsApp rows fired specifically as a Telegram
      // fallback. The dispatcher persists `whatsappRowId` + `channels` in
      // the dashboard notification metadata; we look back 14 days to cover
      // the same window as the Action Center query.
      const fallbackByRowId = new Map<string, { isFallback: boolean; alertType: string | null; severity: string | null; telegramOk: boolean | null }>();
      try {
        const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
        const noteRows = await db.select({
          metadata: userNotifications.metadata,
        }).from(userNotifications).where(and(
          eq(userNotifications.type, 'trustee_action_required'),
          gte(userNotifications.createdAt, since),
        ));
        for (const n of noteRows) {
          const meta: any = n.metadata ?? {};
          const rowId: string | null = meta.whatsappRowId ?? meta.channels?.whatsapp?.rowId ?? null;
          if (!rowId) continue;
          if (fallbackByRowId.has(rowId)) continue;
          fallbackByRowId.set(rowId, {
            isFallback: !!meta.channels?.whatsapp?.isFallback,
            alertType: meta.alertType ?? null,
            severity: meta.severity ?? null,
            telegramOk: meta.channels?.telegram
              ? !!meta.channels.telegram.ok
              : null,
          });
        }
      } catch (err: any) {
        console.warn(`[SENTINEL] whatsapp/recent fallback lookup failed: ${err?.message}`);
      }

      const annotated = rows.map((r) => {
        const tag = fallbackByRowId.get(r.id);
        return {
          ...r,
          alert: tag
            ? {
                isFallback: tag.isFallback,
                alertType: tag.alertType,
                severity: tag.severity,
                telegramOk: tag.telegramOk,
              }
            : null,
        };
      });

      res.json({ status: whatsappStatus(), rows: annotated, count: annotated.length });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Retry a failed (or pending) WhatsApp send. Re-uses the existing outbox row
  // and dispatches via the currently-configured provider.
  app.post('/api/sentinel/whatsapp/:id/retry', adminOrTrustee, async (req: Request, res: Response) => {
    try {
      const result = await retryWhatsAppMessage(req.params.id);
      const code = result.reason === 'not-found'
        ? 404
        : result.reason === 'not-retryable'
          ? 409
          : 200;
      res.status(code).json({ success: result.ok, result });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ---------------------------------------------------------------
  // Telegram (OpenClaw) outbox visibility — parity with WhatsApp panel.
  // ---------------------------------------------------------------

  // Phase 4: Telegram outbox visibility retired. Returns a stable
  // shape so the dashboard panel renders cleanly without errors.
  app.get('/api/sentinel/telegram/recent', adminOrTrustee, async (_req: Request, res: Response) => {
    res.json({
      status: { retired: true, ok: false, channel: 'telegram' },
      rows: [],
      count: 0,
      retired: true,
      retiredReason: 'Phase 4 cutover — Telegram bus removed; OPENCLAW pulls events via the bridge.',
    });
  });
  app.post('/api/sentinel/telegram/:id/retry', adminOrTrustee, async (_req: Request, res: Response) => {
    res.status(410).json({
      success: false,
      retired: true,
      reason: 'Telegram outbox retired in Phase 4. No retry path exists; the original message survives in openclaw_messages as historical record only.',
    });
  });

  // ---------------------------------------------------------------
  // Provider delivery-receipt webhooks (PUBLIC — signature-verified)
  // ---------------------------------------------------------------

  // Meta Cloud API webhook verification handshake.
  app.get('/api/webhooks/whatsapp/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expected = process.env.WHATSAPP_VERIFY_TOKEN;
    if (mode === 'subscribe' && expected && token === expected) {
      return res.status(200).send(String(challenge ?? ''));
    }
    return res.sendStatus(403);
  });

  // Meta Cloud API status callback (sent / delivered / read / failed).
  app.post('/api/webhooks/whatsapp/meta', async (req: Request, res: Response) => {
    try {
      const sig = (req.headers['x-hub-signature-256'] as string) || '';
      const raw = req.rawBody instanceof Buffer
        ? req.rawBody
        : Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      if (!verifyMetaWebhookSignature(raw, sig)) {
        return res.status(401).json({ error: 'invalid signature' });
      }
      const result = await handleMetaStatusWebhook(req.body);
      // Meta requires a 200 quickly even when nothing matched, so it doesn't retry.
      return res.status(200).json({ ok: true, processed: result.processed });
    } catch (error: any) {
      console.error('[WHATSAPP] meta webhook error:', error);
      return res.status(200).json({ ok: false, error: error?.message });
    }
  });

  // Twilio status callback (form-encoded).
  app.post('/api/webhooks/whatsapp/twilio', async (req: Request, res: Response) => {
    try {
      const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
      const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
      const fullUrl = `${proto}://${host}${req.originalUrl.split('?')[0]}`;
      const form: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.body || {})) {
        if (typeof v === 'string') form[k] = v;
      }
      const sig = (req.headers['x-twilio-signature'] as string) || '';
      if (!verifyTwilioWebhookSignature(fullUrl, form, sig)) {
        return res.status(401).json({ error: 'invalid signature' });
      }
      const result = await handleTwilioStatusWebhook(form);
      return res.status(200).json({ ok: true, processed: result.processed });
    } catch (error: any) {
      console.error('[WHATSAPP] twilio webhook error:', error);
      return res.status(200).json({ ok: false, error: error?.message });
    }
  });

  console.log('[SENTINEL] Orchestrator routes registered (admin-protected)');
  console.log('[SENTINEL] Trustee Action Center routes registered: /api/sentinel/trustee-actions, /api/sentinel/integrity-reports, /api/sentinel/whatsapp/status');
  console.log('[SENTINEL] PIXEL trigger route registered: POST /api/sentinel/pixel/trigger');
}
