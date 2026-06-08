CREATE TABLE IF NOT EXISTS "member_artifact_flags" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "artifact_type" varchar(32) NOT NULL,
  "artifact_id" varchar(255) NOT NULL,
  "member_id" varchar(255) NOT NULL,
  "clinic_id" varchar(255),
  "severity" varchar(32) NOT NULL DEFAULT 'normal',
  "message" text NOT NULL,
  "status" varchar(32) NOT NULL DEFAULT 'open',
  "created_at" timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "member_artifact_flags_artifact_idx"
  ON "member_artifact_flags" ("artifact_type", "artifact_id");
CREATE INDEX IF NOT EXISTS "member_artifact_flags_member_idx"
  ON "member_artifact_flags" ("member_id");
