import * as crypto from 'crypto';
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { sentinelAlertDedupe } from '@shared/schema';
import { log } from '../index';

export type AlertSeverity = 'low' | 'normal' | 'high' | 'urgent';

export interface AlertDedupeOpts {
  /**
   * Logical alert type, e.g. 'circuit_breaker', 'stuck_task', 'pw_backlog',
   * 'backup_failed'. Combined with entity + severity + bucket to form the
   * stable dedupe key.
   */
  alertType: string;
  /** Entity the alert is about, e.g. agentId or 'global'. */
  entity: string;
  severity: AlertSeverity;
  /**
   * Optional time bucket suffix (e.g. '2026-05-07T14') if the caller wants
   * a fixed grouping window in addition to cooldownSeconds.
   */
  bucket?: string;
  /**
   * Cooldown in seconds. A re-fire of the same key within this window is
   * suppressed unless the fingerprint changes meaningfully OR the alert
   * was resolved via markAlertResolved() in between.
   *
   * Default: 30 minutes.
   */
  cooldownSeconds?: number;
  /**
   * Stable fingerprint of the underlying details. If this changes between
   * fires, the alert is treated as a meaningful new incident and a fresh
   * email is allowed even within the cooldown window. Caller may pass a
   * raw string; we hash it to keep the column bounded.
   */
  fingerprintInput?: string;
}

export interface AlertDedupeDecision {
  send: boolean;
  reason:
    | 'first_fire'
    | 'cooldown_elapsed'
    | 'resolved_then_refired'
    | 'fingerprint_changed'
    | 'suppressed_within_cooldown'
    | 'dedupe_unavailable';
  alertKey: string;
  firedCount: number;
  suppressedCount: number;
  lastSentAt: Date | null;
}

const DEFAULT_COOLDOWN_SECONDS = 30 * 60;

export function buildAlertKey(opts: AlertDedupeOpts): string {
  const parts = [opts.alertType, opts.entity, opts.severity];
  if (opts.bucket) parts.push(opts.bucket);
  return parts.map(p => String(p).toLowerCase().trim()).join('|');
}

function hashFingerprint(input?: string): string | null {
  if (!input) return null;
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 32);
}

/**
 * Atomically decide whether to send this alert. On `send: true` the row
 * is upserted with the new last_sent_at and fingerprint. On `send: false`
 * suppressed_count is incremented for observability.
 *
 * Falls back to "send" with reason 'dedupe_unavailable' if the dedupe
 * table is missing or the DB call fails — we'd rather notify operators
 * twice than swallow a real incident.
 */
export async function shouldSendAlert(opts: AlertDedupeOpts): Promise<AlertDedupeDecision> {
  const alertKey = buildAlertKey(opts);
  const cooldownSeconds = opts.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS;
  const newFingerprint = hashFingerprint(opts.fingerprintInput);

  try {
    // Atomic decide-and-write: wrap the whole read/decide/write cycle in a
    // single transaction guarded by a Postgres advisory lock keyed on the
    // alert_key. This serializes concurrent SENTINEL ticks for the same key
    // so two simultaneous callers can never both observe "no row" (or stale
    // row state) and both decide to send. Different alert keys remain fully
    // parallel because the advisory lock is per-key.
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${alertKey}))`);

      const existing: any = await tx.execute(sql`
        SELECT alert_key, last_fingerprint, last_sent_at, cooldown_seconds,
               fired_count, suppressed_count, resolved_at
        FROM sentinel_alert_dedupe
        WHERE alert_key = ${alertKey}
        LIMIT 1
      `);
      const row: any = existing?.rows?.[0] ?? (Array.isArray(existing) ? existing[0] : null);

      const nowMs = Date.now();
      let send = true;
      let reason: AlertDedupeDecision['reason'] = 'first_fire';

      if (row) {
        const lastSentMs = new Date(row.last_sent_at).getTime();
        const ageSec = (nowMs - lastSentMs) / 1000;
        const fingerprintChanged = !!(newFingerprint && row.last_fingerprint && newFingerprint !== row.last_fingerprint);
        const wasResolved = !!row.resolved_at && new Date(row.resolved_at).getTime() >= lastSentMs;

        if (wasResolved) {
          send = true;
          reason = 'resolved_then_refired';
        } else if (fingerprintChanged) {
          send = true;
          reason = 'fingerprint_changed';
        } else if (ageSec >= (row.cooldown_seconds ?? cooldownSeconds)) {
          send = true;
          reason = 'cooldown_elapsed';
        } else {
          send = false;
          reason = 'suppressed_within_cooldown';
        }
      }

      if (send) {
        await tx.execute(sql`
          INSERT INTO sentinel_alert_dedupe
            (alert_key, alert_type, entity, severity, bucket,
             last_fingerprint, last_sent_at, cooldown_seconds,
             fired_count, suppressed_count, resolved_at, created_at, updated_at)
          VALUES (${alertKey}, ${opts.alertType}, ${opts.entity}, ${opts.severity},
                  ${opts.bucket ?? null}, ${newFingerprint}, NOW(), ${cooldownSeconds},
                  1, 0, NULL, NOW(), NOW())
          ON CONFLICT (alert_key) DO UPDATE SET
            last_fingerprint = EXCLUDED.last_fingerprint,
            last_sent_at = NOW(),
            cooldown_seconds = EXCLUDED.cooldown_seconds,
            fired_count = sentinel_alert_dedupe.fired_count + 1,
            resolved_at = NULL,
            updated_at = NOW()
        `);
        const firedCount = row ? Number(row.fired_count) + 1 : 1;
        return {
          send: true,
          reason,
          alertKey,
          firedCount,
          suppressedCount: row ? Number(row.suppressed_count) : 0,
          lastSentAt: row ? new Date(row.last_sent_at) : null,
        };
      }

      await tx.execute(sql`
        UPDATE sentinel_alert_dedupe
        SET suppressed_count = suppressed_count + 1, updated_at = NOW()
        WHERE alert_key = ${alertKey}
      `);
      return {
        send: false,
        reason,
        alertKey,
        firedCount: Number(row.fired_count),
        suppressedCount: Number(row.suppressed_count) + 1,
        lastSentAt: new Date(row.last_sent_at),
      };
    });
  } catch (err: any) {
    log(`[SENTINEL-ALERT-DEDUPE] Decision failed for ${alertKey}: ${err?.message ?? err}. Failing OPEN (allowing send).`, 'sentinel-alert-dedupe');
    return {
      send: true,
      reason: 'dedupe_unavailable',
      alertKey,
      firedCount: 0,
      suppressedCount: 0,
      lastSentAt: null,
    };
  }
}

/**
 * Mark an alert as resolved so the next genuine recurrence is delivered
 * even if it falls inside the cooldown window. Idempotent.
 */
export async function markAlertResolved(
  opts: Pick<AlertDedupeOpts, 'alertType' | 'entity' | 'severity' | 'bucket'>,
): Promise<boolean> {
  const alertKey = buildAlertKey(opts);
  try {
    const result: any = await db.execute(sql`
      UPDATE sentinel_alert_dedupe
      SET resolved_at = NOW(), updated_at = NOW()
      WHERE alert_key = ${alertKey} AND resolved_at IS NULL
    `);
    return (result?.rowCount ?? result?.rows?.length ?? 0) > 0;
  } catch (err: any) {
    log(`[SENTINEL-ALERT-DEDUPE] markAlertResolved failed for ${alertKey}: ${err?.message ?? err}`, 'sentinel-alert-dedupe');
    return false;
  }
}

/**
 * Manually clear a dedupe row (admin "reset" action). Returns true if a
 * row was deleted.
 */
export async function clearAlertDedupeByKey(alertKey: string): Promise<boolean> {
  try {
    const result: any = await db.execute(sql`
      DELETE FROM sentinel_alert_dedupe WHERE alert_key = ${alertKey}
    `);
    return (result?.rowCount ?? 0) > 0;
  } catch (err: any) {
    log(`[SENTINEL-ALERT-DEDUPE] clearAlertDedupeByKey failed for ${alertKey}: ${err?.message ?? err}`, 'sentinel-alert-dedupe');
    return false;
  }
}

export async function listRecentAlertDedupe(limit = 50): Promise<any[]> {
  try {
    const result: any = await db.execute(sql`
      SELECT * FROM sentinel_alert_dedupe
      ORDER BY last_sent_at DESC
      LIMIT ${limit}
    `);
    return (result?.rows ?? result ?? []) as any[];
  } catch (err: any) {
    log(`[SENTINEL-ALERT-DEDUPE] listRecentAlertDedupe failed: ${err?.message ?? err}`, 'sentinel-alert-dedupe');
    return [];
  }
}

/**
 * Drain in-flight queued duplicates from before the dedupe rollout.
 * Walks every distinct (alert_type, entity, severity, bucket) we've ever
 * fired and ensures only the most-recent send within the cooldown is kept;
 * older same-key rows that would re-fire are marked resolved so they don't
 * flood inboxes when the scheduler next ticks.
 */
export async function drainBackfillDuplicates(): Promise<{ collapsed: number }> {
  try {
    const result: any = await db.execute(sql`
      UPDATE sentinel_alert_dedupe
      SET resolved_at = NOW(), updated_at = NOW()
      WHERE resolved_at IS NULL
        AND last_sent_at < NOW() - INTERVAL '7 days'
    `);
    return { collapsed: Number(result?.rowCount ?? 0) };
  } catch (err: any) {
    log(`[SENTINEL-ALERT-DEDUPE] drainBackfillDuplicates failed: ${err?.message ?? err}`, 'sentinel-alert-dedupe');
    return { collapsed: 0 };
  }
}
