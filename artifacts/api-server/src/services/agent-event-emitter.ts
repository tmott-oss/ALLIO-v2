/**
 * Phase 2 — central event emitter feeding `agent_event_log`.
 *
 * Every internal Allio runtime signal that OPENCLAW might care about
 * comes through here. Re-emission of the same logical event is a SQL
 * no-op (DB-unique `(source_type, source_ref, content_hash)`), so
 * callers DO NOT need to keep their own dedupe tables.
 *
 * The function is intentionally tiny: do the insert, return the row
 * (or `null` if it was a duplicate). No transport, no Telegram, no
 * WhatsApp — OPENCLAW pulls from `/api/openclaw/events` and decides
 * whether to surface anything.
 */
import { createHash } from 'crypto';
import { db } from '../db';
import { agentEventLog, type AgentEventLog } from '@shared/schema';
import {
  EventTypeSchema,
  PrioritySchema,
  type EventType,
  type Priority,
} from '@shared/openclaw-contract';

export interface EmitEventInput {
  type: EventType;
  sourceAgent: string | null;
  priority?: Priority;
  payload: Record<string, unknown>;
  /**
   * Idempotency triple. If callers omit `contentHash`, we derive a
   * deterministic SHA-256 over `{type, sourceAgent, payload}` — fine
   * for most callers; explicit hashes are preferred when the same
   * payload should be allowed to re-emit (e.g. minute-bucketed health).
   */
  idempotency: {
    sourceType: string;
    sourceRef: string;
    contentHash?: string;
  };
}

export interface EmitEventResult {
  /** Row that was just inserted; `null` means a duplicate idempotency triple. */
  inserted: AgentEventLog | null;
  /** True iff this call wrote a new row. */
  isNew: boolean;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  const entries = Object.entries(value as Record<string, unknown>).sort(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
  );
  return '{' + entries.map(([k, v]) => JSON.stringify(k) + ':' + canonicalize(v)).join(',') + '}';
}

export function deriveContentHash(input: {
  type: string;
  sourceAgent: string | null;
  payload: Record<string, unknown>;
}): string {
  return sha256Hex(
    canonicalize({
      type: input.type,
      sourceAgent: input.sourceAgent,
      payload: input.payload,
    }),
  );
}

export async function emitEvent(input: EmitEventInput): Promise<EmitEventResult> {
  // Validate enum membership at the emit site so off-contract events
  // can never land in the log. Caller bugs become loud, not silent.
  EventTypeSchema.parse(input.type);
  const priority = PrioritySchema.parse(input.priority ?? 'normal');

  const contentHash =
    input.idempotency.contentHash ??
    deriveContentHash({
      type: input.type,
      sourceAgent: input.sourceAgent,
      payload: input.payload,
    });

  try {
    const [row] = await db
      .insert(agentEventLog)
      .values({
        type: input.type,
        sourceAgent: input.sourceAgent,
        priority,
        payload: input.payload as Record<string, unknown>,
        sourceType: input.idempotency.sourceType,
        sourceRef: input.idempotency.sourceRef,
        contentHash,
      })
      .onConflictDoNothing({
        target: [agentEventLog.sourceType, agentEventLog.sourceRef, agentEventLog.contentHash],
      })
      .returning();

    return { inserted: row ?? null, isNew: !!row };
  } catch (err) {
    console.error('[agent-event-emitter] insert failed', err);
    throw err;
  }
}

export const __internal = { sha256Hex, canonicalize };
