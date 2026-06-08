/**
 * Agent Prompt Rollback Routes (Task #367)
 *
 * Provides a soft-revert primitive for agent model/provider versioning.
 * Today, agent versioning is captured by:
 *   - `agent_upgrade_history`  — append-only audit of every applied swap
 *   - `agent_registry`         — current active provider/model per agent
 *
 * Plan #367 referred to a non-existent `agent_evolutions` table. This
 * route builds the same primitive against the tables that actually
 * exist, with zero schema change. Rollback rows are marked by a
 * sentinel `proposalId` prefix `rollback:<reason-slug>:<sourceProposalId?>`
 * so they're trivially queryable without adding columns.
 *
 *   GET  /api/admin/agents/:agentId/versions
 *        Returns current registry state + ordered upgrade history.
 *
 *   POST /api/admin/agents/:agentId/rollback
 *        Body: { targetVersionId?: string, reason: string }
 *        Flips the registry to the chosen prior version, writes a new
 *        history row flagged as a rollback, fires one Telegram-to-Trustee.
 *
 *   GET  /api/admin/agents/:agentId/rollback-stats?days=30
 *        Returns count of rollbacks in the window — feeds a future
 *        "evolution quality" signal.
 *
 * All routes are gated `requireRole("admin", "trustee")`.
 */

import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import { eq, and, desc, like, gte, sql } from 'drizzle-orm';
import { requireRole } from '../working-auth';
import { db } from '../db';
import {
  agentRegistry,
  agentUpgradeHistory,
} from '@shared/schema';
import { notifyTrusteeAction } from '../services/agent-trustee-compat';

const ROLLBACK_PREFIX = 'rollback:';

const RollbackBody = z.object({
  targetVersionId: z.string().uuid().optional(),
  reason: z.string().trim().min(1, 'reason is required').max(500),
});

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function actorIdFrom(req: Request): string {
  const user = (req as any).user || (req as any).session?.user;
  return (
    user?.email ||
    user?.id ||
    (req as any).apiKeyId ||
    'unknown'
  );
}

async function getAgentByIdCaseInsensitive(agentId: string) {
  const rows = await db
    .select()
    .from(agentRegistry)
    .where(sql`upper(${agentRegistry.agentId}) = upper(${agentId})`)
    .limit(1);
  return rows[0];
}

export function registerAgentRollbackRoutes(app: Express): void {
  /**
   * GET /api/admin/agents/:agentId/versions
   * Returns:
   *   {
   *     agentId, name,
   *     current: { provider, model, isActive, updatedAt },
   *     versions: [
   *       { id, proposalId, fromProvider, fromModel, toProvider, toModel,
   *         appliedBy, appliedAt, isRollback }
   *     ]
   *   }
   */
  app.get(
    '/api/admin/agents/:agentId/versions',
    requireRole('admin', 'trustee'),
    async (req: Request, res: Response) => {
      try {
        const { agentId } = req.params;

        const agent = await getAgentByIdCaseInsensitive(agentId);
        if (!agent) {
          return res.status(404).json({ error: `Unknown agent: ${agentId}` });
        }

        const history = await db
          .select()
          .from(agentUpgradeHistory)
          .where(sql`upper(${agentUpgradeHistory.agentId}) = upper(${agentId})`)
          .orderBy(desc(agentUpgradeHistory.appliedAt))
          .limit(50);

        return res.json({
          agentId: agent.agentId,
          name: agent.name,
          current: {
            provider: agent.modelProvider,
            model: agent.aiModel,
            isActive: agent.isActive,
            updatedAt: agent.updatedAt,
          },
          versions: history.map((h) => ({
            id: h.id,
            proposalId: h.proposalId,
            fromProvider: h.fromProvider,
            fromModel: h.fromModel,
            toProvider: h.toProvider,
            toModel: h.toModel,
            appliedBy: h.appliedBy,
            appliedAt: h.appliedAt,
            isRollback: typeof h.proposalId === 'string' && h.proposalId.startsWith(ROLLBACK_PREFIX),
          })),
        });
      } catch (err: any) {
        console.error('[agent-rollback] versions error:', err?.message ?? err);
        return res.status(500).json({ error: err?.message ?? 'internal' });
      }
    },
  );

  /**
   * POST /api/admin/agents/:agentId/rollback
   * Body: { targetVersionId?: string, reason: string }
   *
   * If `targetVersionId` is omitted, rolls back to the immediate previous
   * version (= the `from*` of the most recent history row).
   * If `targetVersionId` is provided, restores that history row's
   * `to*` provider/model (i.e. "make the state as it was right after
   * that swap was applied").
   *
   * Never mutates or deletes prior rows — always inserts a new
   * history row whose proposalId starts with `rollback:`.
   */
  app.post(
    '/api/admin/agents/:agentId/rollback',
    requireRole('admin', 'trustee'),
    async (req: Request, res: Response) => {
      try {
        const { agentId } = req.params;

        const parsed = RollbackBody.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            error: 'invalid_body',
            details: parsed.error.flatten(),
          });
        }
        const { targetVersionId, reason } = parsed.data;

        const agent = await getAgentByIdCaseInsensitive(agentId);
        if (!agent) {
          return res.status(404).json({ error: `Unknown agent: ${agentId}` });
        }
        const currentProvider = agent.modelProvider;
        const currentModel = agent.aiModel;
        if (!currentProvider || !currentModel) {
          return res.status(409).json({
            error: 'agent_has_no_active_model',
            message: 'Cannot rollback an agent with no current provider/model.',
          });
        }

        // Resolve target.
        let targetProvider: string;
        let targetModel: string;
        let sourceProposalId: string | null = null;

        if (targetVersionId) {
          const rows = await db
            .select()
            .from(agentUpgradeHistory)
            .where(eq(agentUpgradeHistory.id, targetVersionId))
            .limit(1);
          const row = rows[0];
          if (!row) {
            return res.status(404).json({ error: 'unknown_target_version' });
          }
          if (row.agentId.toUpperCase() !== agent.agentId.toUpperCase()) {
            return res.status(400).json({ error: 'target_version_belongs_to_other_agent' });
          }
          // Restore to the *post-swap* state of that row.
          targetProvider = row.toProvider;
          targetModel = row.toModel;
          sourceProposalId = row.id;
        } else {
          const rows = await db
            .select()
            .from(agentUpgradeHistory)
            .where(sql`upper(${agentUpgradeHistory.agentId}) = upper(${agentId})`)
            .orderBy(desc(agentUpgradeHistory.appliedAt))
            .limit(1);
          const row = rows[0];
          if (!row) {
            return res.status(409).json({
              error: 'no_prior_version',
              message: 'No upgrade history exists for this agent — nothing to roll back to.',
            });
          }
          // Restore to the *pre-swap* state of the latest applied swap.
          targetProvider = row.fromProvider;
          targetModel = row.fromModel;
          sourceProposalId = row.id;
        }

        if (
          targetProvider === currentProvider &&
          targetModel === currentModel
        ) {
          return res.status(409).json({
            error: 'noop_rollback',
            message: `Agent is already on ${targetProvider}/${targetModel}.`,
          });
        }

        const actor = actorIdFrom(req);
        const reasonSlug = slugify(reason) || 'unspecified';
        const sentinelProposalId = `${ROLLBACK_PREFIX}${reasonSlug}:${sourceProposalId ?? 'manual'}`;

        // Apply atomically: the registry flip and the audit row must
        // either both land or neither. Without this, a failed insert
        // would leave the agent silently on a new model with no audit.
        const inserted = await db.transaction(async (tx) => {
          await tx
            .update(agentRegistry)
            .set({
              modelProvider: targetProvider,
              aiModel: targetModel,
              updatedAt: new Date(),
            })
            .where(eq(agentRegistry.agentId, agent.agentId));

          return await tx
            .insert(agentUpgradeHistory)
            .values({
              proposalId: sentinelProposalId,
              agentId: agent.agentId,
              fromProvider: currentProvider,
              fromModel: currentModel,
              toProvider: targetProvider,
              toModel: targetModel,
              appliedBy: `rollback:${actor}`,
            })
            .returning();
        });

        // Fire-and-forget Telegram. Failure should not undo the rollback.
        notifyTrusteeAction({
          alertType: 'agent_prompt_rollback',
          title: `Agent rollback: ${agent.name}`,
          message:
            `Agent: ${agent.agentId} (${agent.name})\n` +
            `From: ${currentProvider}/${currentModel}\n` +
            `To:   ${targetProvider}/${targetModel}\n` +
            `By:   ${actor}\n` +
            `Reason: ${reason}`,
          severity: 'high',
          fromAgent: 'AGENT_ROLLBACK',
          entity: agent.agentId,
          fingerprintInput: `${agent.agentId}:${sentinelProposalId}`,
          metadata: {
            agentId: agent.agentId,
            from: { provider: currentProvider, model: currentModel },
            to: { provider: targetProvider, model: targetModel },
            sourceProposalId,
            reason,
            actor,
          },
        }).catch((err: any) => {
          console.warn('[agent-rollback] trustee alert failed:', err?.message ?? err);
        });

        return res.json({
          ok: true,
          rollback: inserted[0],
          current: {
            provider: targetProvider,
            model: targetModel,
          },
        });
      } catch (err: any) {
        console.error('[agent-rollback] rollback error:', err?.message ?? err);
        return res.status(500).json({ error: err?.message ?? 'internal' });
      }
    },
  );

  /**
   * GET /api/admin/agents/:agentId/rollback-stats?days=30
   * Returns the count of rollbacks for the agent over the window.
   */
  app.get(
    '/api/admin/agents/:agentId/rollback-stats',
    requireRole('admin', 'trustee'),
    async (req: Request, res: Response) => {
      try {
        const { agentId } = req.params;
        const daysParam = Number.parseInt(String(req.query.days ?? '30'), 10);
        const days = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 365
          ? daysParam
          : 30;
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const rows = await db
          .select({ id: agentUpgradeHistory.id })
          .from(agentUpgradeHistory)
          .where(
            and(
              sql`upper(${agentUpgradeHistory.agentId}) = upper(${agentId})`,
              like(agentUpgradeHistory.proposalId, `${ROLLBACK_PREFIX}%`),
              gte(agentUpgradeHistory.appliedAt, since),
            ),
          );

        return res.json({
          agentId,
          windowDays: days,
          rollbackCount: rows.length,
          since: since.toISOString(),
        });
      } catch (err: any) {
        console.error('[agent-rollback] stats error:', err?.message ?? err);
        return res.status(500).json({ error: err?.message ?? 'internal' });
      }
    },
  );
}
