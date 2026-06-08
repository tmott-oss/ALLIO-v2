-- Add snooze fields to agent_circuit_breaker so staff can acknowledge or snooze
-- repeated offline alerts for an automation agent (Canva, Rupa, etc.).
-- While snoozed_until > now(), repeated closed->open transitions are still
-- recorded but do NOT dispatch a fresh Trustee/email alert.
ALTER TABLE "agent_circuit_breaker"
  ADD COLUMN IF NOT EXISTS "snoozed_until" timestamp,
  ADD COLUMN IF NOT EXISTS "snoozed_at" timestamp,
  ADD COLUMN IF NOT EXISTS "snoozed_by" varchar,
  ADD COLUMN IF NOT EXISTS "snooze_reason" varchar;
