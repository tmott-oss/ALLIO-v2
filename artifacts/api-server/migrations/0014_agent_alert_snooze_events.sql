-- Append-only audit log of every Trustee/email snooze action taken against
-- an automation agent. The current snooze state lives on agent_circuit_breaker
-- (snoozed_until/by/reason), but that row is overwritten when the snooze
-- expires or is cleared. This table preserves the history so post-incident
-- review can answer: "was this outage silenced before, by whom, and why?"
--
-- One row is inserted per snooze. cleared_at/cleared_by/cleared_reason are
-- populated later if the snooze is ended early (manual unsnooze, or replaced
-- by a new snooze before snoozed_until). If cleared_at is NULL at read time
-- and snoozed_until is in the past, the snooze expired naturally — expiry is
-- implicit, never written, so the natural-vs-cleared distinction is preserved.
CREATE TABLE IF NOT EXISTS "agent_alert_snooze_events" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "agent_id" varchar NOT NULL,
  "snoozed_at" timestamp NOT NULL DEFAULT now(),
  "snoozed_until" timestamp NOT NULL,
  "duration_minutes" integer NOT NULL,
  "snoozed_by" varchar NOT NULL,
  "reason" varchar,
  "cleared_at" timestamp,
  "cleared_by" varchar,
  "cleared_reason" varchar
);

CREATE INDEX IF NOT EXISTS "agent_alert_snooze_events_agent_snoozed_idx"
  ON "agent_alert_snooze_events" ("agent_id", "snoozed_at" DESC);
