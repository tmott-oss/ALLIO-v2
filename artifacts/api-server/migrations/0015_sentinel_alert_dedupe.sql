-- SENTINEL alert deduplication ledger.
--
-- Each row represents one logical alert event keyed by
-- (alert_type + entity + severity + bucket). When a SENTINEL pathway wants
-- to fire an alert email/Trustee push, it first consults this table and
-- suppresses the send if last_sent_at is within cooldown_seconds AND the
-- fingerprint of the underlying details has not meaningfully changed.
--
-- A new email is allowed when:
--   1. cooldown_seconds has elapsed since last_sent_at, OR
--   2. the resolved_at column was set (alert cleared) and a new event fires, OR
--   3. last_fingerprint differs from the new event's fingerprint (the
--      underlying details meaningfully changed).
--
-- This table is intentionally separate from sentinel_notifications: that
-- table records every alert *body* shown in the dashboard; this one records
-- the suppression state of the *outbound* delivery (email/Trustee push).
CREATE TABLE IF NOT EXISTS "sentinel_alert_dedupe" (
  "alert_key" varchar PRIMARY KEY,
  "alert_type" varchar NOT NULL,
  "entity" varchar NOT NULL,
  "severity" varchar NOT NULL,
  "bucket" varchar,
  "last_fingerprint" varchar,
  "last_sent_at" timestamp NOT NULL DEFAULT now(),
  "cooldown_seconds" integer NOT NULL DEFAULT 1800,
  "fired_count" integer NOT NULL DEFAULT 1,
  "suppressed_count" integer NOT NULL DEFAULT 0,
  "resolved_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "sentinel_alert_dedupe_type_entity_idx"
  ON "sentinel_alert_dedupe" ("alert_type", "entity");

CREATE INDEX IF NOT EXISTS "sentinel_alert_dedupe_last_sent_idx"
  ON "sentinel_alert_dedupe" ("last_sent_at" DESC);
