/**
 * Phase 4 compatibility shim.
 *
 * The legacy modules `services/openclaw.ts` and `services/trustee-alerts.ts`
 * are deleted in Phase 4. Both exposed a tiny surface that many call
 * sites depended on:
 *
 *   sendToTrustee(fromAgent, message, priority)
 *   notifyTrusteeAction({ alertType, title, message, ... })
 *
 * Both were originally fan-out points to Telegram + WhatsApp + the
 * dashboard. After the cutover OPENCLAW (on the VPS) is the SOLE
 * apex commander — Telegram and the legacy outbox no longer exist.
 * What every legacy caller actually needs is to land a structured
 * event in `agent_event_log`, which OPENCLAW then pulls via the
 * bridge contract.
 *
 * This shim exists so we don't have to mechanically rewrite every
 * caller in the same commit that deletes the legacy modules. New
 * code MUST call `emitEvent` directly with the appropriate contract
 * event type. This file is the LAST permitted indirection.
 */
import { emitEvent } from './agent-event-emitter';
import type { Priority } from '@shared/openclaw-contract';
import { createHash } from 'crypto';

// ---- sendToTrustee --------------------------------------------------------

/**
 * Drop-in replacement for the legacy `sendToTrustee`. Lands an
 * `agent.health.degraded` event in `agent_event_log` so OPENCLAW
 * receives it through the bridge pull endpoint. NO Telegram, NO
 * outbox row, NO kill-switch check — the kill switches are deleted
 * in Phase 4.
 *
 * Returns `true` when the event was newly written OR was a benign
 * idempotent duplicate (both are success — the legacy contract was
 * "did the page reach Trustee at least once"). Returns `false` only
 * when the underlying emit *threw* (DB outage, schema rejection,
 * off-contract event). Callers that fall back when this is `false`
 * (e.g. RUPA) still get correct behavior.
 */
export async function sendToTrustee(
  fromAgent: string,
  message: string,
  priority: Priority = 'normal',
): Promise<boolean> {
  try {
    const safeAgent = (fromAgent || 'SENTINEL').toUpperCase();
    const truncated = message.slice(0, 4096);
    const contentHash = createHash('sha256')
      .update(`${safeAgent}|${priority}|${truncated}`)
      .digest('hex');
    await emitEvent({
      type: 'agent.health.degraded',
      sourceAgent: safeAgent,
      priority,
      payload: { legacyPage: true, message: truncated },
      idempotency: {
        sourceType: 'legacy_send_to_trustee',
        sourceRef: safeAgent,
        contentHash,
      },
    });
    return true;
  } catch (err) {
    console.error('[trustee-compat] sendToTrustee emit failed', err);
    return false;
  }
}

// ---- notifyTrusteeAction --------------------------------------------------

export type TrusteeActionSeverity = 'low' | 'normal' | 'high' | 'urgent';

export interface NotifyTrusteeActionInput {
  alertType: string;
  title: string;
  message: string;
  severity?: TrusteeActionSeverity;
  fromAgent?: string;
  entity?: string;
  fingerprintInput?: string;
  cooldownSeconds?: number;
  metadata?: Record<string, unknown>;
  bypassDedupe?: boolean;
}

export type DeliveryChannelLabel = 'telegram' | 'whatsapp_fallback' | 'both_urgent' | 'none';

export interface NotifyTrusteeActionResult {
  dashboard: { recipients: number; created: number };
  telegram: { attempted: boolean; ok: boolean };
  whatsapp: { attempted: boolean; ok: boolean; rowId?: string; isFallback?: boolean };
  channel: DeliveryChannelLabel;
  dedupe: { send: boolean; reason: string };
}

/**
 * Drop-in replacement for the legacy `notifyTrusteeAction`. Emits an
 * `agent.health.degraded` event carrying the structured payload so
 * OPENCLAW can route it through the bridge pull contract.
 *
 * Dedupe contract: the legacy module ran a Telegram/WhatsApp dedupe
 * cache; Phase 4 moves dedupe down into `agent_event_log` (a DB
 * unique on `(source_type, source_ref, content_hash)`). The shim
 * returns the actual outcome from `emitEvent` so callers that branch
 * on `dedupe.send` (e.g. cross-division-handoff) see truth:
 *   - new row written  → `dedupe.send=true,  reason='event_emitted'`
 *   - duplicate hash   → `dedupe.send=false, reason='duplicate_event'`
 *   - emit threw       → `dedupe.send=false, reason='emit_failed'`
 *
 * `cooldownSeconds` is intentionally NOT honored: the dedupe key is
 * the content hash, so any meaningful content change is sent
 * immediately (legacy time-window dedupe was the wrong primitive for
 * a pull-based bus). `bypassDedupe` is also ignored — callers that
 * truly need to force a re-emit should vary the `fingerprintInput`.
 */
export async function notifyTrusteeAction(
  input: NotifyTrusteeActionInput,
): Promise<NotifyTrusteeActionResult> {
  const severity: TrusteeActionSeverity = input.severity ?? 'normal';
  const priority: Priority =
    severity === 'urgent' ? 'urgent' : severity === 'high' ? 'high' : severity === 'low' ? 'low' : 'normal';
  const fromAgent = (input.fromAgent || 'SENTINEL').toUpperCase();
  const entity = input.entity ?? input.alertType;
  const fingerprintInput = input.fingerprintInput ?? `${input.title}|${input.message}`;
  const contentHash = createHash('sha256')
    .update(`${input.alertType}|${entity}|${fingerprintInput}`)
    .digest('hex');

  let dedupeSend = false;
  let dedupeReason = 'emit_failed';
  try {
    const result = await emitEvent({
      type: 'agent.health.degraded',
      sourceAgent: fromAgent,
      priority,
      payload: {
        legacyAlert: true,
        alertType: input.alertType,
        title: input.title,
        message: input.message,
        severity,
        entity,
        metadata: input.metadata ?? {},
      },
      idempotency: {
        sourceType: 'legacy_notify_trustee_action',
        sourceRef: `${input.alertType}|${entity}`,
        contentHash,
      },
    });
    dedupeSend = result.isNew;
    dedupeReason = result.isNew ? 'event_emitted' : 'duplicate_event';
  } catch (err) {
    console.error('[trustee-compat] notifyTrusteeAction emit failed', err);
  }

  return {
    dashboard: { recipients: 0, created: 0 },
    telegram: { attempted: false, ok: false },
    whatsapp: { attempted: false, ok: false },
    channel: 'none',
    dedupe: { send: dedupeSend, reason: dedupeReason },
  };
}
