-- Task #515: align the sentinel_notification_type DB enum with the schema.
--
-- The shared schema declares "industry_intel" and "daily_digest" in
-- sentinelNotificationTypeEnum, but the live enum had drifted and was
-- missing both values, so SCOUT industry-intel and the daily
-- automation-alert digest failed to persist with:
--   invalid input value for enum sentinel_notification_type: "daily_digest"
--
-- Postgres cannot drop/recreate an in-use enum cleanly, so we add the
-- values in place. Idempotent via IF NOT EXISTS.
ALTER TYPE "sentinel_notification_type" ADD VALUE IF NOT EXISTS 'industry_intel';
ALTER TYPE "sentinel_notification_type" ADD VALUE IF NOT EXISTS 'daily_digest';
