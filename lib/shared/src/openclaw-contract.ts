/**
 * Allio ↔ OPENCLAW REST contract — single source of truth for both sides.
 *
 * This module is the ONLY seam between the Allio runtime (Replit
 * api-server) and the OPENCLAW decision engine (Trustee's VPS). Every
 * payload that crosses the wire is defined here as a Zod schema, so
 * both sides import the same types and off-contract calls are rejected
 * at the boundary.
 *
 * Transport is HTTPS with `Authorization: Bearer ${OPENCLAW_API_KEY}`.
 * The contract is transport-agnostic with respect to how OPENCLAW
 * speaks to the Trustee — WhatsApp today, Telegram once it's stable —
 * the Allio side neither knows nor cares which channel OPENCLAW uses.
 *
 * Contract version is stamped on every response envelope. Both sides
 * MUST refuse to interoperate across major-version mismatches. Minor
 * additions are backwards compatible.
 */
import { z } from "zod";

export const OPENCLAW_CONTRACT_VERSION = "1.0.0" as const;
export const OPENCLAW_CONTRACT_MAJOR = 1 as const;

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Uppercase agent identifier from `lib/shared/src/agents.ts` (e.g. "JURIS"). */
export const AgentIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9_-]*$/, "agentId must be UPPERCASE_WITH_DASHES");
export type AgentId = z.infer<typeof AgentIdSchema>;

export const PrioritySchema = z.enum(["low", "normal", "high", "urgent"]);
export type Priority = z.infer<typeof PrioritySchema>;

/** ISO-8601 UTC timestamp. */
export const IsoTimestampSchema = z.string().datetime({ offset: true });

/** Monotonic event cursor. Opaque to clients; bigint serialized as string. */
export const CursorSchema = z.string().regex(/^\d+$/);
export type Cursor = z.infer<typeof CursorSchema>;

/**
 * Idempotency key — DB-unique `(source_type, source_ref, content_hash)`.
 * Re-emission of the same logical event is a SQL no-op, not a code check.
 */
export const IdempotencyKeySchema = z.object({
  sourceType: z.string().min(1).max(64),
  sourceRef: z.string().min(1).max(256),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/, "sha256 hex"),
});
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

// ---------------------------------------------------------------------------
// Events — Allio emits, OPENCLAW pulls
// ---------------------------------------------------------------------------

/**
 * Closed enum of event kinds Allio can emit to OPENCLAW. Adding a kind
 * requires bumping the contract and updating OPENCLAW's handler table
 * in the same release. Unknown kinds MUST be rejected.
 */
export const EventTypeSchema = z.enum([
  // promise lifecycle
  "promise.created",
  "promise.at_risk",
  "promise.delivered",
  "promise.breached",
  // agent run lifecycle
  "agent.run.started",
  "agent.run.completed",
  "agent.run.failed",
  // cross-division handoff
  "handoff.created",
  "handoff.picked_up",
  "handoff.completed",
  "handoff.overdue",
  // drive (HERMES)
  "drive.file.created",
  "drive.file.updated",
  // direct address response (Trustee → agent → response)
  "agent.direct.response",
  // structural / health (rate-limited at source via idempotencyKey)
  "agent.health.degraded",
  "agent.health.recovered",
  // implementation pipeline
  "implementation.proposed",
  "implementation.applied",
  "implementation.rejected",
  // industry intel (SCOUT) — one signal per supra-threshold item, plus a
  // rolled-up daily digest. SCOUT proposes only; OPENCLAW/Trustee decide.
  "intel.industry.signal",
  "intel.industry.digest",
]);
export type EventType = z.infer<typeof EventTypeSchema>;

// ---------------------------------------------------------------------------
// Industry intel payloads (SCOUT) — strongly-typed event payloads carried
// inside the generic EventEnvelope.payload record. Validated by SCOUT at
// emission time; OPENCLAW imports these to interpret the wire shape.
// ---------------------------------------------------------------------------

/**
 * Relevance tags SCOUT scores items against. Each maps to one or more
 * divisions via the routing table in scout-intel-watcher.ts. Adding a tag
 * is a minor (backwards-compatible) contract change.
 */
export const IntelTagSchema = z.enum([
  "video-models",
  "llm-cost",
  "agent-frameworks",
  "embeddings",
  "mcp",
  "compliance",
  "peptides-regulatory",
  "image-models",
  "audio-models",
  "infrastructure",
  "safety-alignment",
  "open-weights",
]);
export type IntelTag = z.infer<typeof IntelTagSchema>;

export const SuggestedDivisionSchema = z.enum([
  "executive",
  "marketing",
  "financial",
  "legal",
  "engineering",
  "science",
  "support",
]);
export type SuggestedDivision = z.infer<typeof SuggestedDivisionSchema>;

/** Payload for an `intel.industry.signal` event — one supra-threshold item. */
export const IntelIndustrySignalPayloadSchema = z.object({
  headline: z.string().min(1).max(512),
  summary: z.string().min(1).max(4096),
  sourceUrl: z.string().url().max(2048),
  source: z.string().min(1).max(128),
  tags: z.array(IntelTagSchema).min(1),
  /** 0–100 relevance/impact score from SCOUT's scorer. */
  impactScore: z.number().min(0).max(100),
  suggestedDivision: SuggestedDivisionSchema,
  publishedAt: z.string().optional(),
});
export type IntelIndustrySignalPayload = z.infer<typeof IntelIndustrySignalPayloadSchema>;

/** Payload for an `intel.industry.digest` event — the daily roll-up. */
export const IntelIndustryDigestPayloadSchema = z.object({
  date: z.string().min(1).max(32),
  itemCount: z.number().int().min(0),
  scannedCount: z.number().int().min(0),
  topTags: z.array(IntelTagSchema),
  items: z.array(
    z.object({
      headline: z.string().max(512),
      sourceUrl: z.string().url().max(2048),
      impactScore: z.number().min(0).max(100),
      suggestedDivision: SuggestedDivisionSchema,
      tags: z.array(IntelTagSchema),
    }),
  ),
});
export type IntelIndustryDigestPayload = z.infer<typeof IntelIndustryDigestPayloadSchema>;

export const EventEnvelopeSchema = z.object({
  id: z.string().uuid(),
  cursor: CursorSchema,
  type: EventTypeSchema,
  sourceAgent: AgentIdSchema.nullable(),
  priority: PrioritySchema.default("normal"),
  payload: z.record(z.string(), z.unknown()),
  idempotencyKey: IdempotencyKeySchema,
  emittedAt: IsoTimestampSchema,
});
export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;

export const EventsPullQuerySchema = z.object({
  since: CursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type EventsPullQuery = z.infer<typeof EventsPullQuerySchema>;

export const EventsPullResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  events: z.array(EventEnvelopeSchema),
  nextCursor: CursorSchema.nullable(),
});
export type EventsPullResponse = z.infer<typeof EventsPullResponseSchema>;

export const EventAckRequestSchema = z.object({
  ackedAt: IsoTimestampSchema.optional(),
});
export type EventAckRequest = z.infer<typeof EventAckRequestSchema>;

export const EventAckResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  acked: z.boolean(),
  alreadyAcked: z.boolean(),
});
export type EventAckResponse = z.infer<typeof EventAckResponseSchema>;

// ---------------------------------------------------------------------------
// Promises — first-class commitments tracked DB-side
// ---------------------------------------------------------------------------

export const PromiseStatusSchema = z.enum([
  "open",
  "at_risk",
  "delivered",
  "breached",
  "cancelled",
]);
export type PromiseStatus = z.infer<typeof PromiseStatusSchema>;

export const AgentPromiseSchema = z.object({
  id: z.string().uuid(),
  agentId: AgentIdSchema,
  summary: z.string().min(1).max(1024),
  /** Optional human-readable detail; do not use for routing. */
  detail: z.string().max(8192).nullable(),
  dueAt: IsoTimestampSchema,
  /** Warning window in seconds — emit `at_risk` event this far before dueAt. */
  warningWindowSec: z.number().int().min(0).default(4 * 60 * 60),
  status: PromiseStatusSchema,
  deliveryRef: z.string().max(1024).nullable(),
  createdAt: IsoTimestampSchema,
  resolvedAt: IsoTimestampSchema.nullable(),
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type AgentPromise = z.infer<typeof AgentPromiseSchema>;

export const PromisesPullQuerySchema = z.object({
  status: PromiseStatusSchema.optional(),
  agentId: AgentIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});
export type PromisesPullQuery = z.infer<typeof PromisesPullQuerySchema>;

export const PromisesPullResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  promises: z.array(AgentPromiseSchema),
});
export type PromisesPullResponse = z.infer<typeof PromisesPullResponseSchema>;

export const PromiseNudgeRequestSchema = z.object({
  reason: z.enum(["nearing_deadline", "trustee_asked", "operator_check"]),
  note: z.string().max(1024).optional(),
});
export type PromiseNudgeRequest = z.infer<typeof PromiseNudgeRequestSchema>;

export const PromiseNudgeResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  nudged: z.boolean(),
  newStatus: PromiseStatusSchema,
});

// ---------------------------------------------------------------------------
// Commands — OPENCLAW pushes, Allio executes
// ---------------------------------------------------------------------------

/**
 * Every command response carries the new event(s) that will surface on
 * the next `/events` pull, so OPENCLAW can correlate without polling.
 */
export const CommandResultSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  accepted: z.boolean(),
  /** Why a command was refused (capacity, agent paused, off-contract, etc). */
  refusalReason: z.string().max(512).nullable(),
  /** Newly-emitted event ids tied to this command, if any. */
  emittedEventIds: z.array(z.string().uuid()).default([]),
});
export type CommandResult = z.infer<typeof CommandResultSchema>;

export const RunAgentCommandSchema = z.object({
  agentId: AgentIdSchema,
  title: z.string().min(1).max(256),
  description: z.string().max(8192).default(""),
  priority: PrioritySchema.default("normal"),
  /** When set, ties the resulting run to a promise the agent already made. */
  promiseId: z.string().uuid().optional(),
  /** OPENCLAW-side correlation id, echoed back on the resulting events. */
  correlationId: z.string().max(128).optional(),
  /**
   * Optional outbound webhook. When set, Allio POSTs the terminal
   * `agent.run.completed` / `agent.run.failed` event to this URL the moment
   * the run resolves — so the caller does not have to poll `/events`. The
   * POST carries an `X-Allio-Signature: sha256=<hmac>` header (HMAC-SHA256 of
   * the raw body keyed with `OPENCLAW_API_KEY`) for verification. Delivery is
   * best-effort and does not block or fail the run.
   */
  callbackUrl: z.string().url().max(2048).optional(),
});
export type RunAgentCommand = z.infer<typeof RunAgentCommandSchema>;

/**
 * Broadcast a single brief to many agents at once — the "run the whole team"
 * command. When `agentIds` is omitted, Allio targets every currently-active
 * agent in the registry. Each target gets its own work-queue row (so the
 * worker runs them through the real task engine independently) and, if
 * `callbackUrl` is set, its own terminal-event webhook. `correlationId` ties
 * the whole broadcast together so OPENCLAW can group the resulting events.
 */
export const RunTeamCommandSchema = z.object({
  title: z.string().min(1).max(256),
  description: z.string().max(8192).default(""),
  priority: PrioritySchema.default("normal"),
  /** Explicit target list; when omitted/empty, all active agents are targeted. */
  agentIds: z.array(AgentIdSchema).max(128).optional(),
  /** OPENCLAW-side correlation id, echoed back on every resulting event. */
  correlationId: z.string().max(128).optional(),
  /** Optional outbound webhook applied to every agent's terminal run event. */
  callbackUrl: z.string().url().max(2048).optional(),
});
export type RunTeamCommand = z.infer<typeof RunTeamCommandSchema>;

export const RunTeamResultSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  accepted: z.boolean(),
  refusalReason: z.string().max(512).nullable(),
  /** Per-agent enqueue outcome. `enqueued: false` means an idempotent skip. */
  dispatched: z.array(
    z.object({
      agentId: AgentIdSchema,
      workItemId: z.string().uuid().nullable(),
      enqueued: z.boolean(),
    }),
  ),
  /** Count of agents whose work-queue row was newly created this call. */
  totalEnqueued: z.number().int().min(0),
});
export type RunTeamResult = z.infer<typeof RunTeamResultSchema>;

export const PauseAgentCommandSchema = z.object({
  agentId: AgentIdSchema,
  /** Pause duration in seconds; 0 means until-unpause. */
  durationSec: z.number().int().min(0).default(0),
  reason: z.string().max(512),
});
export type PauseAgentCommand = z.infer<typeof PauseAgentCommandSchema>;

export const DirectMessageCommandSchema = z.object({
  /** Target agent the Trustee is addressing. */
  agentId: AgentIdSchema,
  /** Verbatim message body from the Trustee. */
  body: z.string().min(1).max(8192),
  /** OPENCLAW-side conversation id so streamed responses can be threaded. */
  conversationId: z.string().max(128),
  /**
   * `true` if the Trustee expects a synchronous reply; the bridge waits
   * up to a configured deadline and includes the response in the
   * command result. `false` returns immediately and the response shows
   * up as an `agent.direct.response` event.
   */
  awaitResponse: z.boolean().default(false),
  awaitDeadlineSec: z.number().int().min(1).max(120).default(30),
});
export type DirectMessageCommand = z.infer<typeof DirectMessageCommandSchema>;

export const DirectMessageResultSchema = CommandResultSchema.extend({
  response: z
    .object({
      agentId: AgentIdSchema,
      body: z.string(),
      respondedAt: IsoTimestampSchema,
    })
    .nullable(),
});
export type DirectMessageResult = z.infer<typeof DirectMessageResultSchema>;

/**
 * Pre-authorized implementation classes. OPENCLAW MUST refuse to issue
 * an `implement` command outside this set; the Allio side ALSO refuses
 * as defense in depth.
 */
export const ImplementationClassSchema = z.enum([
  "content_copy",
  "marketing_asset",
  "knowledge_base",
  "agent_prompt_tune",
  "config_non_breaking",
]);
export type ImplementationClass = z.infer<typeof ImplementationClassSchema>;

export const ImplementCommandSchema = z.object({
  changeClass: ImplementationClassSchema,
  sourceAgent: AgentIdSchema,
  sourceDriveFileId: z.string().min(1).max(256),
  rationale: z.string().min(1).max(2048),
  /** Trustee-side approval ref, captured by OPENCLAW. */
  trusteeApprovalRef: z.string().max(256).optional(),
});
export type ImplementCommand = z.infer<typeof ImplementCommandSchema>;

// ---------------------------------------------------------------------------
// Network health + handoffs
// ---------------------------------------------------------------------------

export const AgentHealthSchema = z.object({
  agentId: AgentIdSchema,
  division: z.string(),
  isActive: z.boolean(),
  inFlightTasks: z.number().int().min(0),
  openPromises: z.number().int().min(0),
  atRiskPromises: z.number().int().min(0),
  breachedPromises: z.number().int().min(0),
  lastSuccessfulRunAt: IsoTimestampSchema.nullable(),
  pausedUntil: IsoTimestampSchema.nullable(),
});
export type AgentHealth = z.infer<typeof AgentHealthSchema>;

export const NetworkHealthResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  capturedAt: IsoTimestampSchema,
  agents: z.array(AgentHealthSchema),
  workQueueDepth: z.number().int().min(0),
  killSwitchesActive: z.array(z.string()),
});
export type NetworkHealthResponse = z.infer<typeof NetworkHealthResponseSchema>;

export const HandoffResolveRequestSchema = z.object({
  /** "completed" closes the handoff; "cancelled" abandons it. */
  resolution: z.enum(["completed", "cancelled"]),
  note: z.string().max(1024).optional(),
});
export type HandoffResolveRequest = z.infer<typeof HandoffResolveRequestSchema>;

// ---------------------------------------------------------------------------
// Error envelope (uniform across every endpoint)
// ---------------------------------------------------------------------------

export const ErrorCodeSchema = z.enum([
  "OFF_CONTRACT",
  "VERSION_MISMATCH",
  "UNAUTHENTICATED",
  "NOT_FOUND",
  "CONFLICT",
  "AGENT_PAUSED",
  "AGENT_OFFLINE",
  "OUT_OF_POLICY",
  "RATE_LIMITED",
  "INTERNAL",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorResponseSchema = z.object({
  contractVersion: z.literal(OPENCLAW_CONTRACT_VERSION),
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string().max(1024),
    /** Zod-style field path for OFF_CONTRACT violations. */
    field: z.string().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

// ---------------------------------------------------------------------------
// Endpoint registry (string constants for path safety on both sides)
// ---------------------------------------------------------------------------

export const OPENCLAW_ENDPOINTS = {
  eventsPull: "GET /api/openclaw/events",
  eventsAck: "POST /api/openclaw/events/:id/ack",
  promisesPull: "GET /api/openclaw/promises",
  promiseNudge: "POST /api/openclaw/promises/:id/nudge",
  commandRunAgent: "POST /api/openclaw/commands/run-agent",
  commandRunTeam: "POST /api/openclaw/commands/run-team",
  commandPauseAgent: "POST /api/openclaw/commands/pause-agent",
  commandDirectMessage: "POST /api/openclaw/commands/direct-message",
  commandImplement: "POST /api/openclaw/commands/implement",
  networkHealth: "GET /api/openclaw/network/health",
  handoffResolve: "POST /api/openclaw/network/handoffs/:id/resolve",
} as const;
export type OpenClawEndpoint = keyof typeof OPENCLAW_ENDPOINTS;
