-- Task #368: Auto-implementer proposal queue.
-- Changes the auto-implementer used to apply directly now land here as
-- `pending` until the Trustee approves them from the SENTINEL queue.

DO $$ BEGIN
  CREATE TYPE "agent_proposal_status" AS ENUM ('pending', 'approved', 'rejected', 'expired');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "agent_proposals" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "agent_id" varchar NOT NULL,
  "current_version_id" varchar,
  "target_path" varchar NOT NULL,
  "category" varchar NOT NULL,
  "proposed_diff" text NOT NULL,
  "proposing_agent" varchar NOT NULL,
  "rationale" text,
  "drive_file_id" varchar,
  "status" "agent_proposal_status" NOT NULL DEFAULT 'pending',
  "rejection_reason" text,
  "feedback_consumed_at" timestamp,
  "approved_by" varchar,
  "approved_at" timestamp,
  "rejected_by" varchar,
  "rejected_at" timestamp,
  "applied_at" timestamp,
  "apply_error" text,
  "expires_at" timestamp NOT NULL,
  "last_digested_at" timestamp,
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now()
);

-- Idempotency: at most one pending proposal per (agent_id, target_path).
-- The proposeChange() service relies on this for its 23505 merge path.
CREATE UNIQUE INDEX IF NOT EXISTS "agent_proposals_pending_uniq"
  ON "agent_proposals" ("agent_id", "target_path")
  WHERE status = 'pending';

-- Hot path indexes for the queue UI and digest.
CREATE INDEX IF NOT EXISTS "agent_proposals_status_idx"
  ON "agent_proposals" ("status");
CREATE INDEX IF NOT EXISTS "agent_proposals_status_updated_at_idx"
  ON "agent_proposals" ("status", "updated_at");
