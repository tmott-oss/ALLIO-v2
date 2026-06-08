-- Task #300: Show real WhatsApp delivery & read times on the outbox.
-- Adds a dedicated read_at column to whatsapp_outbox so the dashboard's
-- WhatsAppOutboxCard can render the full "queued · sent · delivered ·
-- read" timeline. Previously the 'read' status callback reused
-- delivered_at, which meant true read time was lost.

ALTER TABLE "whatsapp_outbox"
  ADD COLUMN IF NOT EXISTS "read_at" timestamp;
