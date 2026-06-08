/**
 * Phase 2 — HERMES drive steward.
 *
 * HERMES owns the canonical folder hierarchy under
 * `02_DIVISIONS/{division}/{agent}/output/`. Phase 2 ships the
 * stateless surface: pure path helpers, a `registerDriveFile` entry
 * point that emits one event per genuinely-new file, and a silent
 * folder-existence helper that LOGS but never pages the Trustee when a
 * folder is missing (the original 1,260-msg/hour incident root cause).
 *
 * Actual Drive API calls live in the existing Drive service layer; the
 * steward consumes those callbacks. By Phase 4 the legacy
 * auto-implementer health-check chatter is gone and HERMES is the sole
 * producer of `drive.file.*` events.
 */
import { createHash } from 'crypto';
import { emitEvent } from './agent-event-emitter';

export interface DivisionAgentPath {
  division: string;
  agent: string;
}

export function canonicalOutputPath(input: DivisionAgentPath): string {
  const div = input.division.trim();
  const agent = input.agent.trim().toUpperCase();
  if (!div || !agent) throw new Error('canonicalOutputPath: division and agent are required');
  return `02_DIVISIONS/${div}/${agent}/output`;
}

export function canonicalPickupPath(input: DivisionAgentPath): string {
  return `${canonicalOutputPath(input)}/_pickup`;
}

export function canonicalArchivePath(input: DivisionAgentPath, isoYearMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(isoYearMonth)) {
    throw new Error('canonicalArchivePath: isoYearMonth must be YYYY-MM');
  }
  return `${canonicalOutputPath(input)}/_archive/${isoYearMonth}`;
}

/**
 * Single source of truth for "folder X doesn't exist". Logs once,
 * NEVER pages — pre-d09848f this was the dominant noise channel.
 * Returns the path so callers can chain `await ensureFolder(...).then(create)`.
 */
export function noteMissingFolder(path: string, context?: string): string {
  const ctx = context ? ` (${context})` : '';
  console.log(`[hermes] missing folder ${path}${ctx} — silent (will be auto-created by Drive service)`);
  return path;
}

export interface RegisterDriveFileInput {
  driveFileId: string;
  fileName: string;
  mimeType?: string | null;
  /** Originating agent if known; otherwise null (system upload). */
  sourceAgent: string | null;
  division?: string | null;
  /** Canonical Drive path (use canonicalOutputPath to compute). */
  driveFolder: string;
  /** `true` for newly-uploaded files; `false` for in-place edits. */
  kind: 'created' | 'updated';
  /** Free-form metadata bundled into the event payload. */
  context?: Record<string, unknown>;
}

function sha256(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

/**
 * Emit exactly one event per genuinely-new file. Dedupe is enforced by
 * the unique idempotency triple — re-registering the same drive file
 * at the same version is a SQL no-op.
 */
export async function registerDriveFile(input: RegisterDriveFileInput) {
  const eventType = input.kind === 'created' ? 'drive.file.created' : 'drive.file.updated';
  const ref = `${input.driveFileId}|${input.kind}`;
  const hash = sha256(
    `${input.driveFileId}|${input.fileName}|${input.mimeType ?? ''}|${input.kind}`,
  );
  return emitEvent({
    type: eventType,
    sourceAgent: input.sourceAgent ? input.sourceAgent.toUpperCase() : null,
    priority: 'normal',
    payload: {
      driveFileId: input.driveFileId,
      fileName: input.fileName,
      mimeType: input.mimeType ?? null,
      division: input.division ?? null,
      driveFolder: input.driveFolder,
      kind: input.kind,
      ...input.context,
    },
    idempotency: {
      sourceType: 'drive_file',
      sourceRef: ref,
      contentHash: hash,
    },
  });
}
