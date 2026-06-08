/**
 * WhatsApp notifier — sends outbound messages to the Trustee (or other
 * recipients) via either the Meta Cloud API (preferred) or Twilio
 * (fallback). Provider is selected by env config. Every send is recorded
 * in `whatsapp_outbox` so the dashboard can audit / retry.
 *
 * Environment variables:
 *   WHATSAPP_PROVIDER           'meta' | 'twilio' | 'none' (default 'none' → noop)
 *   WHATSAPP_TRUSTEE_NUMBER     E.164 default recipient (e.g. +15551234567)
 *
 *   Meta Cloud API:
 *     WHATSAPP_ACCESS_TOKEN
 *     WHATSAPP_PHONE_NUMBER_ID
 *
 *   Twilio:
 *     TWILIO_ACCOUNT_SID
 *     TWILIO_AUTH_TOKEN
 *     TWILIO_WHATSAPP_FROM        e.g. whatsapp:+14155238886
 */
import { db } from '../db';
import { whatsappOutbox, type WhatsappOutboxRow } from '@shared/schema';
import { and, desc, eq, lt } from 'drizzle-orm';
import crypto from 'crypto';

/**
 * Maximum number of automatic retry attempts before a row is left as
 * "permanently failed". The Trustee can still manually retry past this cap
 * from the dashboard.
 */
export const WHATSAPP_RETRY_MAX_ATTEMPTS = 5;

/**
 * Exponential backoff schedule (in seconds) keyed by the row's current
 * `attempts` value. Index 1 = wait after the 1st failed attempt, etc.
 * Capped at WHATSAPP_RETRY_MAX_ATTEMPTS - 1 entries because no automatic
 * retry runs once attempts >= WHATSAPP_RETRY_MAX_ATTEMPTS.
 *   1 attempt  → wait  2 min
 *   2 attempts → wait  5 min
 *   3 attempts → wait 15 min
 *   4 attempts → wait 60 min
 */
const WHATSAPP_RETRY_BACKOFF_SECONDS: Record<number, number> = {
  1: 2 * 60,
  2: 5 * 60,
  3: 15 * 60,
  4: 60 * 60,
};

function backoffDelaySeconds(attempts: number): number {
  return WHATSAPP_RETRY_BACKOFF_SECONDS[attempts] ?? 60 * 60;
}

export type WhatsAppPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface SendWhatsAppInput {
  to?: string;             // optional override; defaults to WHATSAPP_TRUSTEE_NUMBER
  body: string;
  priority?: WhatsAppPriority;
}

export interface SendWhatsAppResult {
  ok: boolean;
  rowId?: string;
  status: 'sent' | 'pending' | 'failed' | 'noop';
  reason?: string;
  providerMessageId?: string | null;
}

function provider(): 'meta' | 'twilio' | 'none' {
  const p = (process.env.WHATSAPP_PROVIDER || 'none').toLowerCase();
  if (p === 'meta' || p === 'twilio') return p;
  if (process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID) return 'meta';
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_FROM) return 'twilio';
  return 'none';
}

function defaultRecipient(): string | null {
  return process.env.WHATSAPP_TRUSTEE_NUMBER || null;
}

function priorityPrefix(p: WhatsAppPriority): string {
  switch (p) {
    case 'urgent': return '🚨 ';
    case 'high':   return '⚠️ ';
    case 'low':    return 'ℹ️ ';
    default:       return '📩 ';
  }
}

async function sendViaMeta(to: string, body: string): Promise<{ id: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN!;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
  const url = `https://graph.facebook.com/v19.0/${phoneId}/messages`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to.replace(/^whatsapp:/, '').replace(/^\+/, ''),
      type: 'text',
      text: { body, preview_url: true },
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Meta WA ${resp.status}: ${detail.slice(0, 240)}`);
  }
  const data = await resp.json().catch(() => ({}));
  const id = data?.messages?.[0]?.id ?? '';
  return { id };
}

async function sendViaTwilio(to: string, body: string): Promise<{ id: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const tok = process.env.TWILIO_AUTH_TOKEN!;
  const from = process.env.TWILIO_WHATSAPP_FROM!; // whatsapp:+14155238886
  const dest = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`;
  const url = `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`;
  const params = new URLSearchParams({ To: dest, From: from, Body: body });
  // Ask Twilio to POST delivery receipts back to our webhook so the dashboard
  // can show real delivered/read state. Falls back to whatever StatusCallback
  // is configured on the Messaging Service when the env var is unset.
  const callbackUrl = process.env.WHATSAPP_STATUS_CALLBACK_URL
    || (process.env.PUBLIC_URL ? `${process.env.PUBLIC_URL.replace(/\/$/, '')}/api/webhooks/whatsapp/twilio` : '');
  if (callbackUrl) params.set('StatusCallback', callbackUrl);
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${sid}:${tok}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Twilio WA ${resp.status}: ${detail.slice(0, 240)}`);
  }
  const data = await resp.json().catch(() => ({}));
  return { id: data?.sid ?? '' };
}

export async function sendWhatsAppToTrustee(input: SendWhatsAppInput): Promise<SendWhatsAppResult> {
  const priority: WhatsAppPriority = input.priority ?? 'normal';
  const to = input.to || defaultRecipient();
  const body = priorityPrefix(priority) + input.body;
  const prov = provider();

  // Persist intent regardless of provider so the audit row exists.
  const [row] = await db.insert(whatsappOutbox).values({
    toRecipient: to ?? 'unconfigured',
    body,
    provider: prov,
    priority,
    status: 'pending',
  }).returning();

  if (!to) {
    await db.update(whatsappOutbox)
      .set({ status: 'failed', lastError: 'WHATSAPP_TRUSTEE_NUMBER not configured', attempts: 1, lastAttemptAt: new Date() })
      .where(eq(whatsappOutbox.id, row.id));
    return { ok: false, rowId: row.id, status: 'failed', reason: 'no-recipient' };
  }
  if (prov === 'none') {
    // No provider configured — keep row pending so it shows in dashboard.
    return { ok: false, rowId: row.id, status: 'pending', reason: 'no-provider' };
  }

  try {
    const { id } = prov === 'meta'
      ? await sendViaMeta(to, body)
      : await sendViaTwilio(to, body);
    await db.update(whatsappOutbox)
      .set({ status: 'sent', sentAt: new Date(), providerMessageId: id || null, attempts: 1, lastAttemptAt: new Date() })
      .where(eq(whatsappOutbox.id, row.id));
    return { ok: true, rowId: row.id, status: 'sent', providerMessageId: id };
  } catch (err: any) {
    const msg = err?.message || String(err);
    await db.update(whatsappOutbox)
      .set({ status: 'failed', lastError: msg.slice(0, 500), attempts: 1, lastAttemptAt: new Date() })
      .where(eq(whatsappOutbox.id, row.id));
    console.warn(`[WHATSAPP] send failed (${prov}): ${msg}`);
    return { ok: false, rowId: row.id, status: 'failed', reason: msg };
  }
}

/* ------------------------------------------------------------------ */
/* Delivery-receipt webhooks                                           */
/* ------------------------------------------------------------------ */

type CallbackStatus = 'sent' | 'delivered' | 'read' | 'failed';

const STATUS_RANK: Record<'pending' | 'sent' | 'delivered' | 'read', number> = {
  pending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

/**
 * Apply a provider status callback to a row identified by providerMessageId.
 * Status only moves forward (sent < delivered < read); 'failed' is recorded
 * unless the row has already been delivered/read.
 */
export async function recordWhatsAppStatusCallback(opts: {
  providerMessageId: string;
  status: CallbackStatus;
  errorMessage?: string | null;
  timestampMs?: number | null;
}): Promise<{ updated: boolean; rowId?: string; previousStatus?: string }> {
  const id = opts.providerMessageId?.trim();
  if (!id) return { updated: false };

  const [row] = await db
    .select()
    .from(whatsappOutbox)
    .where(eq(whatsappOutbox.providerMessageId, id))
    .limit(1);
  if (!row) return { updated: false };

  const prev = row.status;
  const next = opts.status;

  // failed only overrides if the message hasn't been confirmed delivered/read.
  if (next === 'failed') {
    if (prev === 'delivered' || prev === 'read') {
      return { updated: false, rowId: row.id, previousStatus: prev };
    }
    await db
      .update(whatsappOutbox)
      .set({ status: 'failed', lastError: (opts.errorMessage || 'provider reported failure').slice(0, 500) })
      .where(eq(whatsappOutbox.id, row.id));
    return { updated: true, rowId: row.id, previousStatus: prev };
  }

  const prevRank = STATUS_RANK[prev as keyof typeof STATUS_RANK] ?? -1;
  const nextRank = STATUS_RANK[next];
  if (nextRank <= prevRank) {
    return { updated: false, rowId: row.id, previousStatus: prev };
  }

  const ts = opts.timestampMs && Number.isFinite(opts.timestampMs)
    ? new Date(opts.timestampMs)
    : new Date();

  const patch: Partial<WhatsappOutboxRow> = { status: next };
  if (next === 'sent' && !row.sentAt) patch.sentAt = ts;
  if ((next === 'delivered' || next === 'read') && !row.deliveredAt) patch.deliveredAt = ts;
  if (next === 'read' && !row.readAt) patch.readAt = ts;

  await db.update(whatsappOutbox).set(patch).where(eq(whatsappOutbox.id, row.id));
  return { updated: true, rowId: row.id, previousStatus: prev };
}

/**
 * Verify a Meta Cloud API webhook signature (X-Hub-Signature-256).
 * Returns true when no secret is configured (dev) so local testing works,
 * but rejects mismatches when WHATSAPP_APP_SECRET is set.
 */
export function verifyMetaWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return process.env.NODE_ENV !== 'production';
  if (!signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Verify a Twilio status-callback signature (X-Twilio-Signature).
 * Twilio signs the full URL + sorted POST params concatenated.
 */
export function verifyTwilioWebhookSignature(
  fullUrl: string,
  params: Record<string, string>,
  signatureHeader: string | undefined,
): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return process.env.NODE_ENV !== 'production';
  if (!signatureHeader) return false;
  const sortedKeys = Object.keys(params).sort();
  const data = sortedKeys.reduce((acc, k) => acc + k + (params[k] ?? ''), fullUrl);
  const expected = crypto.createHmac('sha1', token).update(Buffer.from(data, 'utf8')).digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizeMetaStatus(s: string): CallbackStatus | null {
  switch ((s || '').toLowerCase()) {
    case 'sent': return 'sent';
    case 'delivered': return 'delivered';
    case 'read': return 'read';
    case 'failed': return 'failed';
    default: return null;
  }
}

function normalizeTwilioStatus(s: string): CallbackStatus | null {
  switch ((s || '').toLowerCase()) {
    case 'sent': return 'sent';
    case 'delivered': return 'delivered';
    case 'read': return 'read';
    case 'failed':
    case 'undelivered':
      return 'failed';
    default: return null;
  }
}

/**
 * Process a parsed Meta Cloud API webhook payload, applying every status
 * record found inside its entry/changes/value/statuses tree.
 */
export async function handleMetaStatusWebhook(payload: any): Promise<{ processed: number }> {
  let processed = 0;
  const entries: any[] = Array.isArray(payload?.entry) ? payload.entry : [];
  for (const entry of entries) {
    const changes: any[] = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const statuses: any[] = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
      for (const st of statuses) {
        const norm = normalizeMetaStatus(st?.status);
        if (!norm || !st?.id) continue;
        const tsSec = Number(st?.timestamp);
        const tsMs = Number.isFinite(tsSec) ? tsSec * 1000 : null;
        const errMsg = norm === 'failed'
          ? (st?.errors?.[0]?.title || st?.errors?.[0]?.message || null)
          : null;
        const r = await recordWhatsAppStatusCallback({
          providerMessageId: String(st.id),
          status: norm,
          errorMessage: errMsg,
          timestampMs: tsMs,
        });
        if (r.updated) processed++;
      }
    }
  }
  return { processed };
}

/**
 * Process a Twilio status-callback form post. Twilio sends one status per
 * request, keyed by MessageSid.
 */
export async function handleTwilioStatusWebhook(form: Record<string, string>): Promise<{ processed: number }> {
  const sid = form.MessageSid || form.SmsSid;
  const status = form.MessageStatus || form.SmsStatus;
  if (!sid || !status) return { processed: 0 };
  const norm = normalizeTwilioStatus(status);
  if (!norm) return { processed: 0 };
  const errMsg = norm === 'failed'
    ? (form.ErrorMessage || (form.ErrorCode ? `Twilio error ${form.ErrorCode}` : null))
    : null;
  const r = await recordWhatsAppStatusCallback({
    providerMessageId: sid,
    status: norm,
    errorMessage: errMsg,
  });
  return { processed: r.updated ? 1 : 0 };
}

export function whatsappStatus(): {
  provider: 'meta' | 'twilio' | 'none';
  configured: boolean;
  recipient: string | null;
} {
  const prov = provider();
  return { provider: prov, configured: prov !== 'none' && !!defaultRecipient(), recipient: defaultRecipient() };
}

export async function listRecentWhatsApp(limit = 50): Promise<WhatsappOutboxRow[]> {
  return db
    .select()
    .from(whatsappOutbox)
    .orderBy(desc(whatsappOutbox.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

/**
 * Re-send an existing whatsapp_outbox row using the currently-configured
 * provider. Reuses the original recipient + body (which already contains the
 * priority prefix) and updates the same row in place so audit history is
 * preserved. Returns the new status.
 */
export async function retryWhatsAppMessage(rowId: string): Promise<SendWhatsAppResult> {
  const [row] = await db.select().from(whatsappOutbox).where(eq(whatsappOutbox.id, rowId)).limit(1);
  if (!row) {
    return { ok: false, status: 'failed', reason: 'not-found' };
  }
  // Only failed or pending rows are eligible for retry — never re-send a row
  // that the provider already accepted (would duplicate the message).
  if (row.status !== 'failed' && row.status !== 'pending') {
    return { ok: false, rowId: row.id, status: row.status as any, reason: 'not-retryable' };
  }
  const prov = provider();
  const to = row.toRecipient && row.toRecipient !== 'unconfigured'
    ? row.toRecipient
    : defaultRecipient();
  if (!to) {
    await db.update(whatsappOutbox)
      .set({
        status: 'failed',
        lastError: 'WHATSAPP_TRUSTEE_NUMBER not configured',
        attempts: (row.attempts ?? 0) + 1,
        provider: prov,
        lastAttemptAt: new Date(),
      })
      .where(eq(whatsappOutbox.id, row.id));
    return { ok: false, rowId: row.id, status: 'failed', reason: 'no-recipient' };
  }
  if (prov === 'none') {
    await db.update(whatsappOutbox)
      .set({
        status: 'pending',
        lastError: 'no provider configured',
        attempts: (row.attempts ?? 0) + 1,
        provider: prov,
        lastAttemptAt: new Date(),
      })
      .where(eq(whatsappOutbox.id, row.id));
    return { ok: false, rowId: row.id, status: 'pending', reason: 'no-provider' };
  }
  try {
    const { id } = prov === 'meta'
      ? await sendViaMeta(to, row.body)
      : await sendViaTwilio(to, row.body);
    await db.update(whatsappOutbox)
      .set({
        status: 'sent',
        sentAt: new Date(),
        providerMessageId: id || null,
        attempts: (row.attempts ?? 0) + 1,
        provider: prov,
        lastError: null,
        lastAttemptAt: new Date(),
      })
      .where(eq(whatsappOutbox.id, row.id));
    return { ok: true, rowId: row.id, status: 'sent', providerMessageId: id };
  } catch (err: any) {
    const msg = err?.message || String(err);
    await db.update(whatsappOutbox)
      .set({
        status: 'failed',
        lastError: msg.slice(0, 500),
        attempts: (row.attempts ?? 0) + 1,
        provider: prov,
        lastAttemptAt: new Date(),
      })
      .where(eq(whatsappOutbox.id, row.id));
    console.warn(`[WHATSAPP] retry failed (${prov}) for ${row.id}: ${msg}`);
    return { ok: false, rowId: row.id, status: 'failed', reason: msg };
  }
}

/**
 * Background sweep: scans whatsapp_outbox for status='failed' rows that are
 * still under the auto-retry attempt cap and whose backoff window has
 * elapsed, then re-runs retryWhatsAppMessage on each. Rows whose attempts
 * have reached WHATSAPP_RETRY_MAX_ATTEMPTS are left alone — they remain
 * visible in the dashboard and can still be retried manually.
 *
 * Designed to be invoked from a 1-minute scheduler tick. Only retries when
 * a provider is currently configured; if no provider is configured the
 * sweep is a no-op so we don't burn attempts uselessly.
 */
export async function processWhatsAppRetryQueue(): Promise<{
  scanned: number;
  retried: number;
  succeeded: number;
  failed: number;
  skipped: number;
}> {
  const result = { scanned: 0, retried: 0, succeeded: 0, failed: 0, skipped: 0 };
  const prov = provider();
  if (prov === 'none') return result;

  const candidates = await db
    .select()
    .from(whatsappOutbox)
    .where(
      and(
        eq(whatsappOutbox.status, 'failed'),
        lt(whatsappOutbox.attempts, WHATSAPP_RETRY_MAX_ATTEMPTS),
      ),
    )
    .orderBy(desc(whatsappOutbox.createdAt))
    .limit(50);

  result.scanned = candidates.length;
  const now = Date.now();

  for (const row of candidates) {
    const attempts = row.attempts ?? 0;
    if (attempts <= 0) {
      // Defensive: a 'failed' row with 0 attempts shouldn't exist, but if it
      // does, treat it as immediately retryable.
    } else {
      const waitMs = backoffDelaySeconds(attempts) * 1000;
      const last = row.lastAttemptAt ? new Date(row.lastAttemptAt).getTime() : null;
      const reference = last ?? (row.createdAt ? new Date(row.createdAt).getTime() : now);
      if (now - reference < waitMs) {
        result.skipped += 1;
        continue;
      }
    }

    result.retried += 1;
    try {
      const r = await retryWhatsAppMessage(row.id);
      if (r.ok) result.succeeded += 1;
      else result.failed += 1;
    } catch (err: any) {
      result.failed += 1;
      console.warn(`[WHATSAPP] retry queue error for ${row.id}: ${err?.message ?? err}`);
    }
  }

  return result;
}
