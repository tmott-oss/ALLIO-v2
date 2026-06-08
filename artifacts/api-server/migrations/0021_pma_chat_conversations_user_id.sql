-- Task #369 hardening: track conversation ownership so member-visible
-- provenance can enforce per-member access on peptide artifacts.
ALTER TABLE pma_chat_conversations
  ADD COLUMN IF NOT EXISTS user_id varchar;

CREATE INDEX IF NOT EXISTS pma_chat_conversations_user_id_idx
  ON pma_chat_conversations (user_id);
