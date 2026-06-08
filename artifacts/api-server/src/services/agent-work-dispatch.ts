/**
 * Work-queue executor dispatch (Task #447).
 *
 * The agent-work-queue worker (`drainOnce`) is the network's only execution
 * engine — OPENCLAW enqueues a `run-agent` command, the bridge drains the
 * row, and the row is handed to a `WorkQueueExecutor`. Historically the
 * bridge drained with the default no-op executor (the row was just marked
 * succeeded), so every agent except SCOUT produced `result: null` and no
 * real work.
 *
 * This module now bridges the work queue into the REAL task engine: a queued
 * row for any agent without a native handler is turned into an `agent_tasks`
 * row and run through `executeAgentTask`, which performs the agent's actual
 * work (LLM calls, tools, Drive uploads) and reports back a real result. The
 * work-queue worker records that result and fires the optional `callbackUrl`
 * webhook on the terminal `agent.run.completed` / `agent.run.failed` event.
 *
 * SCOUT keeps its narrow native in-process handler (the industry-intel
 * watcher) — it is self-contained and does not go through the task engine.
 */
import type { AgentWorkQueueRow } from '@shared/schema';
import { agentRegistry } from '@shared/schema';
import { agents } from '@shared/agents';
import { eq } from 'drizzle-orm';
import type { WorkQueueExecutor } from './agent-work-queue-worker';
import { runScoutWatcher } from './scout-intel-watcher';
import { executeAgentTask } from './agent-executor';
import { storage } from '../storage';
import { db } from '../db';

type AgentDivision = (typeof agents)[number]['division'];

type Handler = (row: AgentWorkQueueRow) => Promise<{
  success: boolean;
  result?: Record<string, unknown>;
  errorMessage?: string;
}>;

/** Roster-derived division lookup, keyed by UPPERCASE agentId. */
const DIVISION_BY_AGENT: Record<string, AgentDivision> = {};
for (const a of agents) {
  DIVISION_BY_AGENT[a.id.toUpperCase()] = a.division;
}

/**
 * Map the work-queue's string priority onto the numeric `agent_tasks.priority`
 * (lower = more urgent). Anything unrecognised lands at normal.
 */
export function priorityToInt(priority: string | null | undefined): number {
  switch (priority) {
    case 'urgent':
      return 1;
    case 'high':
      return 2;
    case 'normal':
      return 3;
    case 'low':
      return 4;
    default:
      return 3;
  }
}

/**
 * Resolve an agent's division. Prefers the static roster (no DB round-trip);
 * falls back to the live registry for agents not in the roster, and finally
 * to `executive` so a task can always be created.
 */
export async function resolveDivision(agentId: string): Promise<AgentDivision> {
  const upper = agentId.toUpperCase();
  const fromRoster = DIVISION_BY_AGENT[upper];
  if (fromRoster) return fromRoster;
  try {
    const reg = await db
      .select({ division: agentRegistry.division })
      .from(agentRegistry)
      .where(eq(agentRegistry.agentId, upper))
      .limit(1);
    if (reg[0]?.division) return reg[0].division as AgentDivision;
  } catch (err) {
    console.warn(`[agent-work-dispatch] division lookup failed for ${upper}:`, (err as Error).message);
  }
  return 'executive';
}

/**
 * Generic bridge handler: turn a queued work-queue row into a real
 * `agent_tasks` row and run it through the task engine. The returned shape is
 * what the worker records as the work-queue row's `result` and forwards to the
 * `callbackUrl` webhook.
 */
async function runViaTaskEngine(row: AgentWorkQueueRow): Promise<{
  success: boolean;
  result?: Record<string, unknown>;
  errorMessage?: string;
}> {
  const division = await resolveDivision(row.agentId);
  const task = await storage.createAgentTask({
    agentId: row.agentId,
    division,
    title: row.title,
    description: row.description ?? '',
    priority: priorityToInt(row.priority),
    status: 'pending',
    assignedBy: 'OPENCLAW',
  });

  const exec = await executeAgentTask(task.id);
  if (exec.success) {
    return {
      success: true,
      result: {
        taskId: task.id,
        outputUrl: exec.outputUrl ?? null,
        driveFileId: exec.driveFileId ?? null,
      },
    };
  }
  return {
    success: false,
    errorMessage: exec.error ?? 'agent task failed without an error message',
  };
}

/** agentId (as stored on the row, case-insensitive) → native handler. */
const HANDLERS: Record<string, Handler> = {
  SCOUT: async () => {
    const r = await runScoutWatcher();
    return {
      success: true,
      result: {
        scanned: r.scanned,
        signalsEmitted: r.signalsEmitted,
        digestEmitted: r.digestEmitted,
        topTags: r.topTags,
      },
    };
  },
};

/**
 * Build the executor passed to `drainOnce`. Routes by agentId: native handlers
 * (SCOUT) run in-process; every other agent is bridged into the real task
 * engine via `executeAgentTask`.
 */
export function buildWorkQueueExecutor(): WorkQueueExecutor {
  return async (row: AgentWorkQueueRow) => {
    const handler = HANDLERS[String(row.agentId).toUpperCase()];
    try {
      if (handler) return await handler(row);
      return await runViaTaskEngine(row);
    } catch (err) {
      return { success: false, errorMessage: (err as Error).message };
    }
  };
}

export const __dispatchInternal = { HANDLERS, priorityToInt, resolveDivision };
