-- Task: Telegram outbox parity with WhatsApp.
-- Adds retry bookkeeping to openclaw_messages so the trustee dashboard's
-- TelegramOutboxCard can show attempts/lastError/lastAttemptAt and the
-- per-minute retry sweep can honor exponential backoff and the cap.

ALTER TABLE "openclaw_messages"
  ADD COLUMN IF NOT EXISTS "attempts" integer NOT NULL DEFAULT 0;

ALTER TABLE "openclaw_messages"
  ADD COLUMN IF NOT EXISTS "last_error" text;

ALTER TABLE "openclaw_messages"
  ADD COLUMN IF NOT EXISTS "last_attempt_at" timestamp;

CREATE INDEX IF NOT EXISTS "openclaw_messages_status_created_idx"
  ON "openclaw_messages" ("status", "created_at" DESC);
