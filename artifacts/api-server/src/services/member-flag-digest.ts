/**
 * Task #394 — Daily digest of unresolved member-raised AI flags.
 *
 * Once per day (07:00 CST, fired from the central scheduler) we count
 * every row in `member_artifact_flags` whose status is still `open` or
 * `in_review`, group by severity, and email a single summary to the
 * Trustee allowlist with a deep link to /trustee/artifact-flags.
 *
 * When the queue is empty we suppress the email entirely so trustees
 * only hear from us when there is actually something to triage.
 */
import { inArray } from 'drizzle-orm';
import { db } from '../db';
import { memberArtifactFlags } from '@shared/schema';
import { sendEmail } from './gmail';

const FLAG_INBOX_PATH = '/trustee/artifact-flags';

function trusteeRecipients(): string[] {
  return (process.env.TRUSTEE_EMAILS || 'blake@forgottenformula.com')
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e.length > 0);
}

function digestBaseUrl(): string {
  const raw =
    process.env.FFPMA_BASE_URL ||
    process.env.PUBLIC_BASE_URL ||
    process.env.APP_BASE_URL ||
    (process.env.REPLIT_DEV_DOMAIN
      ? `https://${process.env.REPLIT_DEV_DOMAIN}`
      : 'https://forgottenformula.com');
  return raw.replace(/\/+$/, '');
}

export interface MemberFlagDigestResult {
  total: number;
  bySeverity: Record<string, number>;
  byStatus: Record<string, number>;
  emailed: boolean;
  recipients: string[];
  messageId?: string;
  error?: string;
}

export async function buildMemberFlagDigest(): Promise<{
  total: number;
  bySeverity: Record<string, number>;
  byStatus: Record<string, number>;
  oldestCreatedAt: Date | null;
}> {
  const rows = await db
    .select({
      severity: memberArtifactFlags.severity,
      status: memberArtifactFlags.status,
      createdAt: memberArtifactFlags.createdAt,
    })
    .from(memberArtifactFlags)
    .where(inArray(memberArtifactFlags.status, ['open', 'in_review']));

  const bySeverity: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  let oldest: Date | null = null;
  for (const r of rows) {
    bySeverity[r.severity] = (bySeverity[r.severity] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (r.createdAt && (!oldest || r.createdAt < oldest)) oldest = r.createdAt;
  }
  return { total: rows.length, bySeverity, byStatus, oldestCreatedAt: oldest };
}

function renderHtml(args: {
  total: number;
  bySeverity: Record<string, number>;
  byStatus: Record<string, number>;
  oldestCreatedAt: Date | null;
  deepLink: string;
}): string {
  const sevOrder = ['high', 'normal', 'low'];
  const sevRows = sevOrder
    .filter((s) => (args.bySeverity[s] ?? 0) > 0)
    .map(
      (s) =>
        `<tr><td style="padding:4px 12px 4px 0;text-transform:capitalize;">${s}</td>` +
        `<td style="padding:4px 0;font-weight:600;">${args.bySeverity[s]}</td></tr>`,
    )
    .join('');
  const statusRows = ['open', 'in_review']
    .filter((s) => (args.byStatus[s] ?? 0) > 0)
    .map(
      (s) =>
        `<tr><td style="padding:4px 12px 4px 0;">${s}</td>` +
        `<td style="padding:4px 0;font-weight:600;">${args.byStatus[s]}</td></tr>`,
    )
    .join('');
  const oldestLine = args.oldestCreatedAt
    ? `<p style="color:#555;margin:8px 0;">Oldest unresolved flag: ${args.oldestCreatedAt.toISOString()}</p>`
    : '';
  return `<!doctype html>
<html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111;">
  <h2 style="margin:0 0 8px;">Member Artifact Flags — Daily Digest</h2>
  <p style="margin:0 0 16px;">There ${args.total === 1 ? 'is' : 'are'} <strong>${args.total}</strong> unresolved member-raised AI flag${args.total === 1 ? '' : 's'} awaiting Trustee review.</p>
  <table style="border-collapse:collapse;margin-bottom:12px;">
    <thead><tr><th style="text-align:left;padding:4px 12px 4px 0;">Severity</th><th style="text-align:left;padding:4px 0;">Count</th></tr></thead>
    <tbody>${sevRows || '<tr><td colspan="2" style="color:#888;">(none)</td></tr>'}</tbody>
  </table>
  <table style="border-collapse:collapse;margin-bottom:12px;">
    <thead><tr><th style="text-align:left;padding:4px 12px 4px 0;">Status</th><th style="text-align:left;padding:4px 0;">Count</th></tr></thead>
    <tbody>${statusRows || '<tr><td colspan="2" style="color:#888;">(none)</td></tr>'}</tbody>
  </table>
  ${oldestLine}
  <p style="margin:16px 0;"><a href="${args.deepLink}" style="background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;">Open Triage Inbox</a></p>
  <p style="color:#888;font-size:12px;margin-top:24px;">Sent by Allio scheduler. Suppressed when the queue is empty.</p>
</body></html>`;
}

export async function sendDailyMemberFlagDigest(): Promise<MemberFlagDigestResult> {
  const digest = await buildMemberFlagDigest();
  if (digest.total === 0) {
    return {
      total: 0,
      bySeverity: digest.bySeverity,
      byStatus: digest.byStatus,
      emailed: false,
      recipients: [],
    };
  }

  const recipients = trusteeRecipients();
  if (recipients.length === 0) {
    return {
      total: digest.total,
      bySeverity: digest.bySeverity,
      byStatus: digest.byStatus,
      emailed: false,
      recipients: [],
      error: 'no_trustee_recipients_configured',
    };
  }

  const deepLink = `${digestBaseUrl()}${FLAG_INBOX_PATH}`;
  const subject = `[Allio] ${digest.total} unresolved member flag${digest.total === 1 ? '' : 's'} — daily digest`;
  const html = renderHtml({ ...digest, deepLink });

  const [primary, ...rest] = recipients;
  const cc = rest.length > 0 ? rest.join(',') : undefined;
  const result = await sendEmail(primary, subject, html, cc);

  return {
    total: digest.total,
    bySeverity: digest.bySeverity,
    byStatus: digest.byStatus,
    emailed: result.success,
    recipients,
    messageId: result.messageId,
    error: result.error,
  };
}
