-- Task #304: Surface real Telegram read receipts on the outbox card.
--
-- The Telegram bot now records when the Trustee actually opens (or, as a
-- proxy, replies in) the chat so the dashboard timeline can append a
-- final "read" segment matching the WhatsApp four-step flow. The column
-- is nullable: existing rows stay NULL until a future read event fires.
--
-- Idempotent — safe to re-run.
ALTER TABLE "openclaw_messages"
  ADD COLUMN IF NOT EXISTS "read_at" timestamp;
