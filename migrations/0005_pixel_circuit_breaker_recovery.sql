-- Task #218: PIXEL/Playwright circuit breaker auto-recovery + visibility.
-- * half_open_successes: counter of consecutive successful probes while in
--   the half_open state. Used by recordPlaywrightSuccess() to enforce a
--   configurable healthy window before fully closing the breaker.
-- * last_trip_reason: human-readable error message captured the last time
--   the breaker tripped closed -> open. Surfaced on the Automation Health
--   dashboard so operators don't have to dig through logs to see why an
--   agent (e.g. PIXEL/CANVA) was paused.
-- Idempotent — safe to re-run.
ALTER TABLE "agent_circuit_breaker"
  ADD COLUMN IF NOT EXISTS "half_open_successes" integer NOT NULL DEFAULT 0;
ALTER TABLE "agent_circuit_breaker"
  ADD COLUMN IF NOT EXISTS "last_trip_reason" varchar;
