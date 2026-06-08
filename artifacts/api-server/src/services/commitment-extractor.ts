/**
 * Commitment extractor (2026-05-29).
 *
 * When an agent replies to the Trustee in chat and commits to delivering
 * something on a timeline ("I'll have it by Friday", "within 48 hours"),
 * that needs to become a deadline-bound `agent_promise` so the breach
 * engine + OPENCLAW poller can hold the agent to it.
 *
 * The old behavior was brittle regex phrase-matching that produced a
 * deadline-less tracked task — so the promise never had a `dueAt` and the
 * breach engine never fired. This service replaces that detection with a
 * fast, cheap Gemini Flash-lite extraction that answers a single question:
 * did the agent just commit to delivering something with a timeline, and
 * if so what is the absolute ISO 8601 deadline?
 *
 * Resilience is a hard requirement: if the LLM call fails, times out, or
 * returns malformed output, extraction degrades to "no commitment" plus a
 * logged COMMITMENT-EXTRACTION-FAILED warning — it must never crash the
 * chat path.
 */
import { createHash } from 'crypto';
import { GEMINI_FLASH_LITE } from '../utils/gemini-models';
import { emitPromise } from './agent-promise-tracker';

/** Structured result of asking the LLM whether the reply contained a commitment. */
export interface CommitmentExtraction {
  committed: boolean;
  summary: string;
  /** Absolute ISO 8601 timestamp of the deadline, or null when none is parseable. */
  dueAt: string | null;
}

export interface ExtractCommitmentInput {
  trusteeMessage: string;
  agentReply: string;
  agentName: string;
  now?: Date;
}

export type GeminiCaller = (prompt: string) => Promise<string>;

export interface ExtractCommitmentDeps {
  /** Injectable LLM caller (defaults to Gemini Flash-lite). */
  caller?: GeminiCaller;
  /** Whether the LLM provider is configured (defaults to Gemini availability). */
  available?: () => boolean;
}

/** Default deadline applied when a commitment has no parseable timeline. */
export const DEFAULT_COMMITMENT_DEADLINE_SEC = 48 * 60 * 60;

function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export function buildExtractionPrompt(input: ExtractCommitmentInput, now: Date): string {
  return `You are a strict commitment auditor for an AI agent network. Read the Trustee's message and the agent's reply, then decide whether the agent committed to DELIVERING a concrete deliverable on a timeline.

Current time (ISO 8601 UTC): ${now.toISOString()}

Trustee message:
"""
${input.trusteeMessage}
"""

Agent (${input.agentName}) reply:
"""
${input.agentReply}
"""

A "commitment" means the agent promised to produce, deliver, send, complete, finish, or have something ready. General discussion, brainstorming, listing options, asking a clarifying question, or refusing the work are NOT commitments.

Respond with ONLY a JSON object — no markdown fences, no prose:
{
  "committed": boolean,
  "summary": "<one short sentence describing exactly what was promised; empty string when not committed>",
  "dueAt": "<absolute ISO 8601 timestamp of the deadline resolved relative to the current time above, or null>"
}

Rules:
- Resolve relative times ("tomorrow", "by Friday", "within 48 hours", "end of week", "next Monday") into an absolute ISO 8601 timestamp based on the current time above.
- If the agent committed but gave no parseable timeline, set "committed": true and "dueAt": null.
- If there is no commitment, set "committed": false, "summary": "", "dueAt": null.
- Output strictly valid JSON only.`;
}

/**
 * Parse + normalize a raw LLM response into a CommitmentExtraction.
 * Tolerant of markdown code fences and surrounding prose. Any parse
 * failure or shape mismatch returns a safe non-commitment result.
 */
export function parseExtraction(raw: string): CommitmentExtraction {
  const safe: CommitmentExtraction = { committed: false, summary: '', dueAt: null };
  if (!raw || typeof raw !== 'string') return safe;

  // Strip ```json ... ``` fences and isolate the first JSON object.
  let text = raw.trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return safe;
  const jsonSlice = text.slice(start, end + 1);

  let parsed: any;
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    return safe;
  }
  if (!parsed || typeof parsed !== 'object') return safe;

  const committed = parsed.committed === true;
  if (!committed) return safe;

  const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';

  let dueAt: string | null = null;
  if (typeof parsed.dueAt === 'string' && parsed.dueAt.trim()) {
    const d = new Date(parsed.dueAt.trim());
    if (!Number.isNaN(d.getTime())) dueAt = d.toISOString();
  }

  return { committed: true, summary, dueAt };
}

/**
 * Run the commitment extraction. Never throws: on any provider error or
 * malformed output it logs a COMMITMENT-EXTRACTION-FAILED warning and
 * returns a non-commitment result so the chat path is unaffected.
 */
export async function extractCommitment(
  input: ExtractCommitmentInput,
  deps: ExtractCommitmentDeps = {},
): Promise<CommitmentExtraction> {
  const now = input.now ?? new Date();
  try {
    const available = deps.available ?? defaultAvailable;
    if (!available()) {
      return { committed: false, summary: '', dueAt: null };
    }
    const caller = deps.caller ?? defaultCaller;
    const raw = await caller(buildExtractionPrompt(input, now));
    return parseExtraction(raw);
  } catch (err: any) {
    console.warn(
      `[COMMITMENT-EXTRACTION-FAILED] could not extract commitment for ${input.agentName}: ${err?.message ?? err}`,
    );
    return { committed: false, summary: '', dueAt: null };
  }
}

function defaultAvailable(): boolean {
  // Imported lazily so the module stays cheap to load and easy to mock.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { isGeminiAvailable } = require('./gemini-provider');
  return isGeminiAvailable();
}

async function defaultCaller(prompt: string): Promise<string> {
  const { geminiDeepAnalysis } = await import('./gemini-provider');
  return geminiDeepAnalysis(prompt, { model: GEMINI_FLASH_LITE, maxTokens: 256 });
}

export interface CreatePromiseFromCommitmentInput {
  agentId: string;
  extraction: CommitmentExtraction;
  trusteeMessage: string;
  agentReply: string;
  source: string;
  now?: Date;
  /** Default deadline applied when no timeline is parseable. */
  defaultDeadlineSec?: number;
}

export interface CreatePromiseFromCommitmentResult {
  created: boolean;
  isNew: boolean;
  promiseId: string | null;
  dueAt: Date | null;
  assumedDeadline: boolean;
  error?: string;
}

/**
 * Stable idempotency hash for a chat-originated commitment. Deliberately
 * excludes `dueAt` so an assumed (now-relative) default deadline does not
 * defeat dedupe — the same commitment summary from the same agent maps to
 * one promise. Relies on the existing unique index on
 * (agent_id, content_hash).
 */
export function chatCommitmentHash(agentId: string, summary: string): string {
  const normalized = summary.trim().toLowerCase().replace(/\s+/g, ' ');
  return sha256Hex(`${agentId.toUpperCase()}|chat-commitment|${normalized}`);
}

/**
 * Turn a detected commitment into an `agent_promise` via the existing
 * `emitPromise` path (which fires `promise.created` and feeds the breach
 * engine). When the extraction had no timeline, a default deadline is
 * applied and the promise records that the deadline was assumed.
 */
export async function createPromiseFromCommitment(
  input: CreatePromiseFromCommitmentInput,
  emit: typeof emitPromise = emitPromise,
): Promise<CreatePromiseFromCommitmentResult> {
  if (!input.extraction.committed) {
    return { created: false, isNew: false, promiseId: null, dueAt: null, assumedDeadline: false };
  }

  const now = input.now ?? new Date();
  const defaultSec = input.defaultDeadlineSec ?? DEFAULT_COMMITMENT_DEADLINE_SEC;

  let dueAt: Date;
  let assumedDeadline = false;
  if (input.extraction.dueAt) {
    const parsed = new Date(input.extraction.dueAt);
    if (Number.isNaN(parsed.getTime())) {
      dueAt = new Date(now.getTime() + defaultSec * 1000);
      assumedDeadline = true;
    } else {
      dueAt = parsed;
    }
  } else {
    dueAt = new Date(now.getTime() + defaultSec * 1000);
    assumedDeadline = true;
  }

  const summary =
    input.extraction.summary && input.extraction.summary.trim()
      ? input.extraction.summary.trim()
      : `Chat commitment from ${input.agentId}`;

  const detail =
    `Auto-created from Trustee chat on ${now.toISOString()}.\n` +
    (assumedDeadline
      ? `DEADLINE ASSUMED: the agent gave no parseable timeline; defaulted to ${dueAt.toISOString()} (+${Math.round(
          defaultSec / 3600,
        )}h).\n`
      : `Deadline extracted from the agent's reply.\n`) +
    `\nTRUSTEE ASKED:\n${input.trusteeMessage.slice(0, 1000)}\n` +
    `\n${input.agentId} REPLIED:\n${input.agentReply.slice(0, 2000)}\n` +
    `\nSource: ${input.source}.`;

  try {
    const { promise, isNew } = await emit({
      agentId: input.agentId,
      summary,
      detail,
      dueAt,
      contentHash: chatCommitmentHash(input.agentId, summary),
    });
    return {
      created: true,
      isNew,
      promiseId: promise.id,
      dueAt: promise.dueAt,
      assumedDeadline,
    };
  } catch (err: any) {
    return {
      created: false,
      isNew: false,
      promiseId: null,
      dueAt,
      assumedDeadline,
      error: err?.message ?? String(err),
    };
  }
}
