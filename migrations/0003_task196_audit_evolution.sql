-- Task #196: Cross-Division Integrity Audit + Self-Evolving Model Loop
-- These objects are also created by drizzle-kit push (project policy).
-- This file is a captured migration for environments running drizzle-kit migrate.

DO $$ BEGIN
  CREATE TYPE "agent_upgrade_proposal_status" AS ENUM ('proposed', 'applied', 'rejected', 'superseded');
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "cross_division_health_snapshots" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "window_days" integer NOT NULL DEFAULT 7,
  "snapshot" jsonb NOT NULL,
  "flagged_count" integer NOT NULL DEFAULT 0,
  "created_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "agent_upgrade_proposals" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "agent_id" varchar NOT NULL,
  "current_provider" varchar NOT NULL,
  "current_model" varchar NOT NULL,
  "proposed_provider" varchar NOT NULL,
  "proposed_model" varchar NOT NULL,
  "category" varchar NOT NULL,
  "rationale" text NOT NULL,
  "score_current" real,
  "score_proposed" real,
  "evaluation_details" jsonb,
  "status" "agent_upgrade_proposal_status" NOT NULL DEFAULT 'proposed',
  "reviewed_by" varchar,
  "reviewed_at" timestamp,
  "review_notes" text,
  "created_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "agent_upgrade_history" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "proposal_id" varchar,
  "agent_id" varchar NOT NULL,
  "from_provider" varchar NOT NULL,
  "from_model" varchar NOT NULL,
  "to_provider" varchar NOT NULL,
  "to_model" varchar NOT NULL,
  "applied_by" varchar NOT NULL,
  "applied_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "model_evaluations" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "run_id" varchar NOT NULL,
  "agent_id" varchar NOT NULL,
  "category" varchar NOT NULL,
  "provider" varchar NOT NULL,
  "model" varchar NOT NULL,
  "is_incumbent" boolean NOT NULL DEFAULT false,
  "quality_score" real,
  "latency_score" real,
  "cost_score" real,
  "composite_score" real,
  "benchmark_notes" text,
  "created_at" timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "model_evaluations_run_id_idx" ON "model_evaluations" ("run_id");
CREATE INDEX IF NOT EXISTS "agent_upgrade_proposals_status_idx" ON "agent_upgrade_proposals" ("status");
CREATE INDEX IF NOT EXISTS "agent_upgrade_history_agent_idx" ON "agent_upgrade_history" ("agent_id", "applied_at");
