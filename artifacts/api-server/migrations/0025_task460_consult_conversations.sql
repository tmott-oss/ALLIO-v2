-- Task #460: persisted Science Division agent consult conversations.
--
-- Stores agent (Science Division) consultations server-side, keyed by
-- user + agent, so practitioners can reopen full transcripts across
-- sessions instead of relying on transient client storage. Idempotent.
CREATE TABLE IF NOT EXISTS "consult_conversations" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "user_id" varchar NOT NULL,
  "user_name" varchar,
  "agent_id" varchar NOT NULL,
  "agent_name" varchar,
  "title" varchar NOT NULL DEFAULT 'New Consultation',
  "status" varchar DEFAULT 'active',
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "consult_messages" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "conversation_id" integer NOT NULL,
  "role" varchar NOT NULL,
  "content" text NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "consult_conversations_user_id_idx"
  ON "consult_conversations" ("user_id", "updated_at");

CREATE INDEX IF NOT EXISTS "consult_messages_conversation_id_idx"
  ON "consult_messages" ("conversation_id", "created_at");
