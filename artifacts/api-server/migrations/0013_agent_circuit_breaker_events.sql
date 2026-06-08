-- Append-only history of circuit-breaker open/recover transitions per
-- automation agent. Powers the "recent events" list on the Automation Health
-- panel so staff can see how often an agent has tripped recently and whether
-- alerts were suppressed by an active snooze window.
CREATE TABLE IF NOT EXISTS "agent_circuit_breaker_events" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "agent_id" varchar NOT NULL,
  "transition" varchar NOT NULL,
  "alert_suppressed" boolean NOT NULL DEFAULT false,
  "consecutive_failures" integer NOT NULL DEFAULT 0,
  "reason" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "agent_circuit_breaker_events_agent_created_idx"
  ON "agent_circuit_breaker_events" ("agent_id", "created_at" DESC);
