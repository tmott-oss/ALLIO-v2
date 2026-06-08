-- Task #396: Let members see when their flag has been resolved.
--
-- When a trustee transitions a member_artifact_flags row to resolved or
-- dismissed they can attach an optional `resolution_note`. We also stamp
-- who closed the flag and when, so the member-facing provenance expander
-- can surface the outcome back to the member who raised it.
--
-- All columns are nullable for backward compatibility. Idempotent.
ALTER TABLE "member_artifact_flags"
  ADD COLUMN IF NOT EXISTS "resolution_note" text,
  ADD COLUMN IF NOT EXISTS "resolved_at" timestamp,
  ADD COLUMN IF NOT EXISTS "resolved_by" varchar(255);
