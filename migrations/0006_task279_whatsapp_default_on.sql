-- Task #279: Make WhatsApp the backup channel for Trustee alerts.
-- The dispatcher now uses Telegram as primary and WhatsApp as the
-- automatic fallback (and parallel escalation on `urgent`). For the
-- fallback to actually engage out of the box, WhatsApp must be on by
-- default for newly-created notification-preference rows.
--
-- We intentionally do NOT back-fill existing rows here. A user who
-- explicitly turned WhatsApp off (with otherwise-default settings) is
-- indistinguishable from an auto-created row, and silently re-enabling
-- their muted channel would violate the "existing per-user channel
-- mutes still work" requirement. New rows pick up the new default; the
-- application's `notifyTrusteeAction` dispatcher additionally treats a
-- missing prefs row as both-channels-on so the fallback engages even
-- before any row exists.
--
-- Idempotent — safe to re-run.
ALTER TABLE "user_notification_preferences"
  ALTER COLUMN "whatsapp_enabled" SET DEFAULT true;
