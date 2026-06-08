-- Task #515: align the sentinel_notification_type DB enum with the schema.
--
-- lib/shared/src/schema.ts already declares "industry_intel" and
-- "daily_digest" in sentinelNotificationTypeEnum, but the live enum had
-- drifted and was missing both values. SCOUT's industry-intel and the
-- daily automation-alert digest both persist notifications of these
-- types, so inserts failed with:
--   invalid input value for enum sentinel_notification_type: "daily_digest"
--
-- Postgres cannot drop/recreate an in-use enum cleanly, so we add the
-- values in place. Idempotent via IF NOT EXISTS.
ALTER TYPE "sentinel_notification_type" ADD VALUE IF NOT EXISTS 'industry_intel';
ALTER TYPE "sentinel_notification_type" ADD VALUE IF NOT EXISTS 'daily_digest';
