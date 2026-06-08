/**
 * Auto-Implementer Proposal Mode
 *
 * The auto-implementer used to mutate active agent prompts / behavior files
 * the moment it decided to. Twice it regressed an agent and we only noticed
 * via downstream SENTINEL alerts. Now every prompt/behavior change lands here
 * as a `pending` row and ships only after a one-tap Trustee approval.
 *
 * Public surface:
 *   - proposeChange()  — auto-implementer (and any agent self-proposing)
 *                        funnels here instead of mutating files directly.
 *   - applyProposal()  — single source of truth that actually mutates files.
 *                        Both the direct-apply path (allowlisted agents) and
 *                        the approve path go through this one function.
 *   - approveProposal(), rejectProposal(), expireOldProposals(),
 *     sendDailyDigest(), consumeRejectionFeedback().
 *
 * The direct-apply allowlist is intentionally narrow: ALLIO_AUTO_APPLY_AGENTS
 * (comma-separated env var) plus a small hardcoded set for low-risk
 * categories. Everything else proposes.
 */

import crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { and, eq, gt, lt, sql, desc, isNull } from 'drizzle-orm';
import { db } from '../db';
import { agentProposals, type AgentProposal, type InsertAgentProposal } from '@shared/schema';
import { sendToTrustee } from './agent-trustee-compat';

const PROPOSAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TRUSTEE_QUEUE_BASE = process.env.SENTINEL_QUEUE_URL || '/trustee/agent-proposals';

// Default-deny. Agents listed here (or in ALLIO_AUTO_APPLY_AGENTS) keep
// their pre-368 direct-apply behavior. Keep this list small and obvious.
const HARDCODED_DIRECT_APPLY: ReadonlyArray<string> = [];

// Window the digest uses to enumerate "newly expired since the last
// digest". Querying the DB directly (rather than tracking an in-memory
// counter) makes the count correct across process restarts and survives
// expiry happening from either the daily run OR the mid-day sweep.
const DIGEST_EXPIRY_LOOKBACK_HOURS = 26;

function getAllowlist(): Set<string> {
  const envList = (process.env.ALLIO_AUTO_APPLY_AGENTS || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return new Set<string>([...HARDCODED_DIRECT_APPLY.map((s) => s.toUpperCase()), ...envList]);
}

/**
 * Whether the auto-implementer is allowed to skip the proposal queue for
 * the given agent. Defaults to false (= propose). Operators flip a single
 * agent on by adding it to ALLIO_AUTO_APPLY_AGENTS.
 */
export function isDirectApplyAllowed(agentId: string): boolean {
  return getAllowlist().has(agentId.toUpperCase());
}

function hashContent(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex').substring(0, 16);
}

function currentVersionForTarget(targetPath: string): string | null {
  try {
    if (!fs.existsSync(targetPath)) return null;
    const buf = fs.readFileSync(targetPath);
    return hashContent(buf.toString('utf8'));
  } catch {
    return null;
  }
}

export interface ProposeChangeInput {
  agentId: string;
  proposingAgent: string;
  category: 'code' | 'knowledge_base' | string;
  targetPath: string;
  proposedContent: string;
  rationale?: string | null;
  driveFileId?: string | null;
}

export interface ProposeChangeResult {
  proposalId: string;
  status: 'pending' | 'updated';
  alreadyPending: boolean;
}

/**
 * Insert (or update) a pending proposal. Idempotent on (agentId, targetPath):
 * a second call for the same target while the first is still pending updates
 * the existing row in place rather than creating a duplicate.
 */
export async function proposeChange(input: ProposeChangeInput): Promise<ProposeChangeResult> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_MS);
  const currentVersionId = currentVersionForTarget(input.targetPath);

  // Look up existing pending row. We do this read-then-write under the
  // partial unique index so a race surfaces as a 23505 we catch below.
  const existing = await db
    .select()
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.agentId, input.agentId),
        eq(agentProposals.targetPath, input.targetPath),
        eq(agentProposals.status, 'pending'),
      ),
    )
    .limit(1);

  if (existing.length > 0) {
    const row = existing[0];
    await db
      .update(agentProposals)
      .set({
        proposedDiff: input.proposedContent,
        rationale: input.rationale ?? row.rationale,
        proposingAgent: input.proposingAgent,
        driveFileId: input.driveFileId ?? row.driveFileId,
        category: input.category,
        currentVersionId: currentVersionId ?? row.currentVersionId,
        // Refresh TTL on update — a new proposal worth re-evaluating
        // deserves another 7 days before expiry.
        expiresAt,
        updatedAt: now,
      })
      .where(eq(agentProposals.id, row.id));
    return { proposalId: row.id, status: 'updated', alreadyPending: true };
  }

  const insertValues: InsertAgentProposal = {
    agentId: input.agentId,
    proposingAgent: input.proposingAgent,
    category: input.category,
    targetPath: input.targetPath,
    proposedDiff: input.proposedContent,
    rationale: input.rationale ?? null,
    driveFileId: input.driveFileId ?? null,
    currentVersionId,
    status: 'pending',
    expiresAt,
  } as InsertAgentProposal;

  try {
    const [row] = await db.insert(agentProposals).values(insertValues).returning();
    return { proposalId: row.id, status: 'pending', alreadyPending: false };
  } catch (err: any) {
    // 23505 = unique_violation on the partial pending index. Re-fetch and
    // merge into the row that won the race.
    if (err?.code === '23505' || err?.cause?.code === '23505') {
      const refetch = await db
        .select()
        .from(agentProposals)
        .where(
          and(
            eq(agentProposals.agentId, input.agentId),
            eq(agentProposals.targetPath, input.targetPath),
            eq(agentProposals.status, 'pending'),
          ),
        )
        .limit(1);
      if (refetch.length > 0) {
        await db
          .update(agentProposals)
          .set({
            proposedDiff: input.proposedContent,
            rationale: input.rationale ?? refetch[0].rationale,
            updatedAt: now,
            expiresAt,
          })
          .where(eq(agentProposals.id, refetch[0].id));
        return { proposalId: refetch[0].id, status: 'updated', alreadyPending: true };
      }
    }
    throw err;
  }
}

/**
 * The one and only path that actually writes a proposed change to disk.
 * Direct-apply (allowlist) and approve both go through here so any future
 * change to apply continues working through approval.
 *
 * Returns { targetPath, backupPath } for parity with the old per-category
 * helpers, so callers that wanted backup paths still get them.
 */
export async function applyProposal(opts: {
  category: string;
  targetPath: string;
  content: string;
}): Promise<{ targetPath: string; backupPath: string }> {
  const projectRoot = process.cwd();

  let resolvedTargetPath: string;
  if (opts.category === 'knowledge_base') {
    const kbDir = path.resolve(projectRoot, 'knowledge-base');
    if (!fs.existsSync(kbDir)) fs.mkdirSync(kbDir, { recursive: true });
    // Strip any leading slash, then ensure the resolved path stays inside
    // kbDir. Without this an approved proposal with a target_path like
    // "../etc/passwd.md" would escape the KB directory.
    const rawName = opts.targetPath.replace(/^\/+/, '');
    const withExt = rawName.endsWith('.md') ? rawName : `${rawName}.md`;
    resolvedTargetPath = path.resolve(kbDir, withExt);
    const kbDirWithSep = kbDir.endsWith(path.sep) ? kbDir : kbDir + path.sep;
    if (resolvedTargetPath !== kbDir && !resolvedTargetPath.startsWith(kbDirWithSep)) {
      throw new Error(`Path traversal attempt blocked (knowledge_base): ${opts.targetPath}`);
    }
  } else {
    const safeRelative = opts.targetPath.startsWith('/')
      ? opts.targetPath.substring(1)
      : opts.targetPath;
    resolvedTargetPath = path.resolve(projectRoot, safeRelative);
    const rootWithSep = projectRoot.endsWith(path.sep) ? projectRoot : projectRoot + path.sep;
    if (resolvedTargetPath !== projectRoot && !resolvedTargetPath.startsWith(rootWithSep)) {
      throw new Error(`Path traversal attempt blocked: ${resolvedTargetPath}`);
    }
  }

  const backupPath = resolvedTargetPath + `.backup-${Date.now()}`;
  const dir = path.dirname(resolvedTargetPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  if (fs.existsSync(resolvedTargetPath)) {
    fs.copyFileSync(resolvedTargetPath, backupPath);
  } else {
    fs.writeFileSync(backupPath, 'EMPTY_BACKUP_MARKER');
  }

  fs.writeFileSync(resolvedTargetPath, opts.content);
  return { targetPath: resolvedTargetPath, backupPath };
}

export async function approveProposal(
  id: string,
  approver: string,
): Promise<{ ok: true; appliedAt: Date } | { ok: false; error: string }> {
  const [row] = await db.select().from(agentProposals).where(eq(agentProposals.id, id)).limit(1);
  if (!row) return { ok: false, error: 'Proposal not found' };
  if (row.status !== 'pending') {
    return { ok: false, error: `Proposal is ${row.status}, cannot approve` };
  }

  try {
    await applyProposal({
      category: row.category,
      targetPath: row.targetPath,
      content: row.proposedDiff,
    });
  } catch (err: any) {
    await db
      .update(agentProposals)
      .set({ applyError: err.message, updatedAt: new Date() })
      .where(eq(agentProposals.id, id));
    return { ok: false, error: `Apply failed: ${err.message}` };
  }

  const now = new Date();
  await db
    .update(agentProposals)
    .set({
      status: 'approved',
      approvedBy: approver,
      approvedAt: now,
      appliedAt: now,
      applyError: null,
      updatedAt: now,
    })
    .where(eq(agentProposals.id, id));

  // Touch rebuild marker so the runtime picks up code changes on next boot.
  try {
    fs.writeFileSync(path.join(process.cwd(), '.rebuild-needed'), Date.now().toString());
  } catch {}

  return { ok: true, appliedAt: now };
}

export async function rejectProposal(
  id: string,
  rejector: string,
  reason: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!reason || reason.trim().length < 3) {
    return { ok: false, error: 'A one-line rejection reason is required.' };
  }
  const [row] = await db.select().from(agentProposals).where(eq(agentProposals.id, id)).limit(1);
  if (!row) return { ok: false, error: 'Proposal not found' };
  if (row.status !== 'pending') {
    return { ok: false, error: `Proposal is ${row.status}, cannot reject` };
  }
  const now = new Date();
  await db
    .update(agentProposals)
    .set({
      status: 'rejected',
      rejectedBy: rejector,
      rejectedAt: now,
      rejectionReason: reason.trim(),
      updatedAt: now,
    })
    .where(eq(agentProposals.id, id));
  return { ok: true };
}

/**
 * Marks pending proposals older than the TTL as `expired` and returns the
 * rows that just transitioned. The daily digest uses this to surface a
 * one-line summary of "the following proposals expired since yesterday".
 */
export async function expireOldProposals(): Promise<AgentProposal[]> {
  const now = new Date();
  const expired = await db
    .update(agentProposals)
    .set({ status: 'expired', updatedAt: now })
    .where(and(eq(agentProposals.status, 'pending'), lt(agentProposals.expiresAt, now)))
    .returning();
  return expired;
}

export async function listPendingProposals(): Promise<AgentProposal[]> {
  return db
    .select()
    .from(agentProposals)
    .where(eq(agentProposals.status, 'pending'))
    .orderBy(desc(agentProposals.createdAt));
}

export async function getProposal(id: string): Promise<AgentProposal | null> {
  const [row] = await db.select().from(agentProposals).where(eq(agentProposals.id, id)).limit(1);
  return row ?? null;
}

/**
 * Pulls unconsumed rejection-reason feedback for a given proposing agent
 * and marks it consumed. The auto-implementer calls this at the start of
 * each cycle so previously-rejected proposals influence the next iteration.
 */
export async function consumeRejectionFeedback(proposingAgent: string): Promise<
  Array<{
    agentId: string;
    targetPath: string;
    rationale: string | null;
    rejectionReason: string;
    rejectedAt: Date | null;
  }>
> {
  const rows = await db
    .select()
    .from(agentProposals)
    .where(
      and(
        eq(agentProposals.proposingAgent, proposingAgent),
        eq(agentProposals.status, 'rejected'),
        isNull(agentProposals.feedbackConsumedAt),
      ),
    );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  await db
    .update(agentProposals)
    .set({ feedbackConsumedAt: new Date() })
    .where(sql`${agentProposals.id} = ANY(${ids})`);
  return rows.map((r) => ({
    agentId: r.agentId,
    targetPath: r.targetPath,
    rationale: r.rationale,
    rejectionReason: r.rejectionReason ?? '(no reason)',
    rejectedAt: r.rejectedAt,
  }));
}

/**
 * Builds and (if non-empty) sends the once-daily Trustee digest. Suppressed
 * entirely when there are zero pending proposals. Includes a one-line tail
 * mentioning proposals expired since the last digest. Stamps `lastDigestedAt`
 * on the rows that were included.
 */
export async function sendDailyDigest(): Promise<{ sent: boolean; pending: number; expired: number }> {
  // Expire any stale rows the mid-cycle sweep hasn't caught yet so the
  // pending list below is accurate. The expiry total reported in the
  // digest is sourced from a DB query (not just this call's return) so
  // expiries done by the 12h sweep still get surfaced reliably.
  await expireOldProposals();
  const pending = await listPendingProposals();

  // Count every proposal that became `expired` in the lookback window —
  // regardless of whether the daily run or the mid-cycle sweep did the
  // transition. This is the "expired since last digest" number.
  const expiredCutoff = new Date(Date.now() - DIGEST_EXPIRY_LOOKBACK_HOURS * 60 * 60 * 1000);
  const expiredRecent = await db
    .select({ id: agentProposals.id })
    .from(agentProposals)
    .where(and(eq(agentProposals.status, 'expired'), gt(agentProposals.updatedAt, expiredCutoff)));
  const expiredCount = expiredRecent.length;

  // Hard suppression: no Telegram on days with zero pending proposals,
  // even when some rows expired. Those expiries will still get reported
  // in the next non-empty digest because the lookback window is 26h.
  if (pending.length === 0) {
    console.log(
      `[AGENT-PROPOSALS] Daily digest suppressed — 0 pending` +
        (expiredCount > 0 ? ` (${expiredCount} expired in last ${DIGEST_EXPIRY_LOOKBACK_HOURS}h carried forward).` : '.'),
    );
    return { sent: false, pending: 0, expired: expiredCount };
  }

  const lines: string[] = [];
  lines.push(`Auto-Implementer Daily Digest — ${pending.length} pending proposal(s)`);
  lines.push(`Review queue: ${TRUSTEE_QUEUE_BASE}`);
  lines.push('');
  for (const p of pending.slice(0, 20)) {
    const rationaleSnippet = (p.rationale || p.proposedDiff || '').replace(/\s+/g, ' ').slice(0, 120);
    lines.push(`• [${p.agentId}] ${p.targetPath}\n  why: ${rationaleSnippet}`);
  }
  if (pending.length > 20) {
    lines.push(`…and ${pending.length - 20} more in the queue.`);
  }
  if (expiredCount > 0) {
    lines.push('');
    lines.push(`${expiredCount} proposal(s) auto-expired since the last digest (no action taken).`);
  }

  await sendToTrustee('SENTINEL', lines.join('\n'), 'normal');

  // Stamp digested-at on the rows we just mentioned.
  const ids = pending.slice(0, 20).map((p) => p.id);
  if (ids.length > 0) {
    await db
      .update(agentProposals)
      .set({ lastDigestedAt: new Date() })
      .where(sql`${agentProposals.id} = ANY(${ids})`);
  }

  return { sent: true, pending: pending.length, expired: expiredCount };
}
