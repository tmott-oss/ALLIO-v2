# OPENCLAW VPS Specification

**Status:** Foundation (Phase 1) — written. Build (Phase 3) — pending.
**Contract:** `lib/shared/src/openclaw-contract.ts` v1.0.0.
**Owner:** Trustee (Michael Blake) operates the VPS; this spec is the
build contract for the OPENCLAW process that runs there.

## Purpose

OPENCLAW is the **sole apex commander** of the 47-agent network. It is
the only process that:

1. Speaks autonomously to the Trustee. The Allio runtime (Replit
   api-server) is forbidden by CI grep guards from calling any
   Trustee-facing transport (`api.telegram.org`, WhatsApp Business
   `graph.facebook.com/.../messages`, Twilio, SMTP).
2. Decides which events warrant the Trustee's attention, which to
   batch into the digest, and which to swallow.
3. Has pre-authorized implementation rights for a small set of
   change classes (see *Pre-authorized implementation classes*).
4. Tracks every agent promise and proactively warns the Trustee
   before a slip.

Allio's job is to be a clean, idempotent surface area. OPENCLAW's job
is to be a decisive, well-behaved voice with a paper trail.

## Runtime location

- **OPENCLAW** — Trustee's VPS, separate repo, ships independently.
- **Allio** — Replit api-server. Exposes the REST contract; never
  initiates outbound to the Trustee.

The two communicate only through the contract at
`lib/shared/src/openclaw-contract.ts`. Both sides Zod-validate every
request and response. Off-contract calls are 400'd at the boundary.

## Transport-agnostic Trustee channel

OPENCLAW chooses how it speaks to the Trustee per its own config:

- **Today:** WhatsApp Business (or WhatsApp Web via a session
  bridge — operator's choice on the VPS).
- **Once stable:** Telegram. Telegram stays dark until OPENCLAW's
  own outbox + retry + dead-letter is proven against a 24h soak
  test on the VPS.
- **Possibly later:** SMS, email, push. Adding a transport is a
  VPS-side change only; the Allio contract never names a channel.

The Allio side does not know and does not care which channel
OPENCLAW used to surface an event. There is one inbox model on
Allio's side (`trustee_inbox`), one paper trail.

## Decision engine

OPENCLAW pulls `/api/openclaw/events?since=<cursor>` on a configurable
poll interval (default 5s). For each event it decides one of:

| Disposition | Behavior |
|-------------|----------|
| `surface_now` | Send to Trustee on current transport immediately |
| `surface_in_digest` | Buffer until next scheduled digest |
| `swallow` | Ack and drop — informational only |
| `escalate` | Send with high-priority transport flag + page until acked |

### Urgency rules (default policy, configurable)

- `priority="urgent"` → `surface_now`.
- `promise.breached` → `surface_now`.
- `agent.health.degraded` for a *consumer-tier* agent during a known
  Drive event → `swallow` (HERMES emits one event per real file).
- Anything else with `priority="high"` → `surface_now` unless the
  per-agent rate limit (default: 1 page / agent / hour) is exceeded,
  in which case `surface_in_digest`.
- `normal` and `low` → `surface_in_digest`.

### Digest cadence

Default: 8am and 6pm Trustee-local. Each digest summarizes:

- New promises created since last digest, grouped by agent.
- Promises now `at_risk` (within `warningWindowSec` of `dueAt`).
- Promises delivered.
- Cross-division handoffs in flight beyond their SLA.
- The single sentence "All agents healthy" or a per-agent breach list.

Trustee can change cadence with one VPS-side config edit (no Allio
change needed). A normal day must deliver ≤ 4 OPENCLAW messages total.

## Pre-authorized implementation classes

OPENCLAW may issue `POST /api/openclaw/commands/implement` only for
these `changeClass` values (enforced both VPS-side and Allio-side):

- `content_copy` — text changes to member-facing copy / marketing.
- `marketing_asset` — non-code creative drops to `dist/public/assets/auto`.
- `knowledge_base` — new entries in agent knowledge files.
- `agent_prompt_tune` — prompt updates that don't change agent
  identity / division / model routing.
- `config_non_breaking` — feature-flag toggles and similar.

Anything outside this set requires the Trustee's explicit reply on the
voice channel. OPENCLAW MUST NOT widen this set without a contract
version bump.

## Trustee intent parser

Inbound from the Trustee comes in two shapes:

1. **Replies to OPENCLAW.** Free-text natural language. OPENCLAW
   parses for intent against a closed grammar (run X on Y, pause X
   for Nh, what's stuck, ship it, abort X, talk to X about Y). On
   match it issues the corresponding command(s) over the contract.
   On no match it asks one clarifying question, never silently drops.
2. **Direct address.** "@agent-id …" prefix. OPENCLAW logs the
   exchange but does not gate it: it issues
   `POST /api/openclaw/commands/direct-message` with
   `awaitResponse=true` and streams the reply back to the Trustee
   verbatim, plus a one-line "logged" header.

## Resilience (VPS-side)

OPENCLAW owns its own retry and delivery semantics. Allio is not
involved.

- **Outbox.** Every Trustee-bound message is persisted before transport.
- **Retry.** Exponential backoff, configurable. WhatsApp errors and
  Telegram errors have transport-specific terminal classifiers (e.g.
  "bot blocked by user" → no further retries; flag for Trustee on
  next channel).
- **Dead-letter.** After N retries, message moves to DLQ, OPENCLAW
  surfaces "delivery failed for {n} messages, last error: {err}" on
  the next live channel. A `getDLQ()` admin command lists them.
- **Cursor durability.** Event cursor persists to local disk on
  every ack. A VPS crash resumes exactly from the last acked event.
- **Allio downtime.** OPENCLAW retries `GET /events` indefinitely
  with backoff; never alerts the Trustee about Allio downtime more
  than once per outage window (default: 30 min).

## Authentication

- Allio side: `Authorization: Bearer ${OPENCLAW_API_KEY}` required on
  every endpoint. Constant-time comparison. Missing / wrong → 401
  with `ErrorResponse { code: "UNAUTHENTICATED" }`.
- VPS side: same key on the way back if/when Allio ever calls
  OPENCLAW (Phase 3+ may add a notifications webhook for the
  dashboard).
- Key rotation: OPENCLAW supports two-key window (primary +
  secondary) during rotation. Allio currently does single-key; key
  rotation is a Trustee operation on both sides at the same moment.

## What the VPS-side build must include

1. HTTP client for the Allio contract (typed against `openclaw-contract.ts`).
2. Cursor-persistent event pull loop.
3. Disposition engine (rules above + config overrides).
4. Per-transport adapter(s) — WhatsApp first, Telegram second.
5. Local outbox + retry + DLQ.
6. Intent parser for Trustee replies.
7. Digest composer.
8. Admin CLI: `claw status`, `claw dlq`, `claw pause-transport`,
   `claw cursor`, `claw test-fire <agent>`.

## What the VPS-side build must NOT include

- Direct DB access to Allio's Postgres. The REST contract is the
  only seam.
- Any agent logic. Agents live in Allio. OPENCLAW only commands
  them.
- Hard-coded agent lists. The roster comes from
  `GET /api/openclaw/network/health`.

## Smoke handshake (Phase 3 acceptance)

End-to-end exercise, recorded as the Phase 3 / Phase 4 gate:

1. Allio emits an `agent.run.started` event for HIPPOCRATES.
2. OPENCLAW pulls and acks.
3. OPENCLAW pushes `POST /commands/direct-message` (Trustee asks
   "what are you working on?").
4. Allio routes to HIPPOCRATES, returns response.
5. HIPPOCRATES emits `promise.created` (deliverable + dueAt).
6. OPENCLAW pulls, confirms to Trustee on transport.
7. Agent completes, emits `promise.delivered` with `deliveryRef`.
8. OPENCLAW pulls, notifies Trustee.

Trustee sees three messages total. Allio emits exactly four events.
That ratio is the acceptance criterion.

---

## Operator connection quick-start (hand this to the VPS operator)

The Allio side is **live and correct**. To connect the VPS, the
OPENCLAW process needs exactly two things — nothing else:

1. **Base URL:** the production Allio deployment, with the bridge
   path appended:

   ```
   https://<allio-production-domain>/api/openclaw
   ```

   Use the domain the Trustee opens the production dashboard at (the
   published deployment, **not** a `*.replit.dev` dev URL). All bridge
   routes hang off this base, e.g. `GET .../api/openclaw/events`.

2. **API key:** send it as a bearer token on **every** request:

   ```
   Authorization: Bearer <OPENCLAW_API_KEY>
   ```

   This must be the **production** deployment's `OPENCLAW_API_KEY`.
   The production environment has its own secret store, separate from
   dev — a dev key will be rejected in prod.

### First three calls to confirm the link

```bash
BASE="https://<allio-production-domain>/api/openclaw"
KEY="<OPENCLAW_API_KEY>"

# 1. Auth check — MUST be 401 (proves the bridge + auth are reachable)
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/events?since=0"

# 2. Pull events — MUST be 200 with an events[] array
curl -s -H "Authorization: Bearer $KEY" "$BASE/events?since=0"

# 3. Roster/health — MUST be 200 with the agent list
curl -s -H "Authorization: Bearer $KEY" "$BASE/network/health"
```

Then run the cursor-persistent pull loop (poll `GET /events?since=<cursor>`,
ack each with `POST /events/:id/ack`) per *Decision engine* above.

### Common failure: `401 invalid api key`

If `GET /events` returns `401 {code: UNAUTHENTICATED, ... invalid api key}`
**with** a bearer header, the URL/endpoint is correct but the key does
not match production. Fix by aligning the VPS's key with the production
`OPENCLAW_API_KEY` (copy the prod value to the VPS, or set both to the
same value). This is a Trustee/operator secret operation on both sides.

## Connection status / verification log

- **2026-05-29:** Allio bridge verified healthy in dev — `GET /events`
  returns 401 without a key, 200 + queued events with the key, and
  `GET /network/health` returns all 47 agents. Production deployment
  logs show the VPS **is reaching** `GET /api/openclaw/events` but
  receiving `401 invalid api key` → correct endpoint, **wrong/mismatched
  API key**. Next action is operator-side: align the VPS key with prod
  `OPENCLAW_API_KEY`. End-to-end "connected" is reached when prod logs
  show authenticated `GET /events` (200) followed by `POST /events/:id/ack`
  and the event's `acked_at` populates.
- **2026-05-29 (CONNECTED ✅):** End-to-end handshake verified operational.
  Root cause of the 401s: the VPS `"Allio Agent Network Monitor"` cron job
  (`~/.openclaw/cron/jobs.json`) had the API key **hardcoded inline in its
  prompt text** (not read from `.env`), and the operator had originally loaded
  the wrong secret (`FFPMA_API_KEY`, `allio_…`) instead of `OPENCLAW_API_KEY`
  (`oc_…`). After the operator patched the cron job with the correct
  `OPENCLAW_API_KEY` and added explicit ack instructions, prod logs at
  `07:30:20Z` show `GET /api/openclaw/events 200` followed by
  `POST /api/openclaw/events/477c4510…/ack 200`, and the production
  `agent_event_log` row (`cursor 1`, `agent.health.degraded`) now has
  `acked_at = 2026-05-29 07:30:28`. Queue clear.
- **2026-05-29 (PHASE 3 LIVE ✅):** Operator replaced the stateless cron
  job with a dedicated durable poller (`openclaw-poller.js`) running under
  PM2 (`pm2 start … --name openclaw-poller`, `pm2 save`). It reads the
  `oc_…` key from `.env`, persists the cursor to `.openclaw_cursor`, acks
  each event, then advances `since` to `nextCursor`. The stateless
  `"Allio Agent Network Monitor"` cron job was **disabled** to avoid polling
  conflicts. Prod logs confirm steady state: clean drain at `07:36:19Z`
  (`GET /events 200` → `POST /events/477c4510…/ack 200`), then continuous
  `GET /events 200` (~5s cadence) with no acks (queue empty) and zero 401s.
  Bridge is fully operational end-to-end.
- **Behavioral note for the poller:** `GET /events?since=<cursor>` is
  **cursor-windowed** (`WHERE cursor > since`), **not** ack-filtered. Polling
  with a fixed `since=0` will keep returning the same earliest cursor
  window/page (and re-acking the same events) on each cycle. Acks are
  idempotent so this is harmless, but to
  stop re-fetching, the poller should advance `since` to the `nextCursor`
  returned by the previous response.
- **Notes:** This bridge is **PULL/POLL only** — there is no push
  webhook on this surface. The `OPENCLAW_WEBHOOK_URL` secret is unused
  (0 code references) and can be ignored or removed. VPS SSH management
  scripts (`scripts/operational/*`) accept either `VPS_HOST`/`VPS_USERNAME`
  or the actual secret names `VPS_SERVER_IP`/`VPS_USER`.
