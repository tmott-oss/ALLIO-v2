-- Task #395: per-flag audit trail.
--
-- Records every status transition the trustee triage UI performs
-- against `member_artifact_flags`, capturing who changed what and
-- when. Append-only — never UPDATE/DELETE. Idempotent.
CREATE TABLE IF NOT EXISTS "member_artifact_flag_events" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "flag_id" varchar NOT NULL,
  "from_status" varchar(32),
  "to_status" varchar(32) NOT NULL,
  "actor_id" varchar(255) NOT NULL,
  "actor_name" varchar(255),
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "member_artifact_flag_events_flag_id_idx"
  ON "member_artifact_flag_events" ("flag_id");
