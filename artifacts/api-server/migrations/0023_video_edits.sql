-- Task #373: Video Editor for PRISM renders
DO $$ BEGIN
  CREATE TYPE "video_edit_status" AS ENUM ('draft', 'rendering', 'complete', 'failed', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "video_edits" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "parent_run_id" varchar,
  "child_run_id" varchar,
  "parent_video_path" varchar,
  "parent_drive_file_id" varchar,
  "editor_id" varchar,
  "title" varchar,
  "status" "video_edit_status" DEFAULT 'draft',
  "manifest_snapshot" jsonb DEFAULT '{}'::jsonb,
  "draft_state" jsonb DEFAULT '{}'::jsonb,
  "render_progress" integer DEFAULT 0,
  "render_message" text,
  "output_video_path" varchar,
  "output_drive_file_id" varchar,
  "output_drive_link" varchar,
  "error_message" text,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now(),
  "completed_at" timestamp
);

CREATE INDEX IF NOT EXISTS "video_edits_parent_run_id_idx" ON "video_edits" ("parent_run_id");
CREATE INDEX IF NOT EXISTS "video_edits_editor_id_idx" ON "video_edits" ("editor_id");
CREATE INDEX IF NOT EXISTS "video_edits_status_idx" ON "video_edits" ("status");
