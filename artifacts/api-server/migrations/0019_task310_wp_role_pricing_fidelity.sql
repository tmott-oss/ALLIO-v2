-- Task #310: WordPress Roles & Pricing Fidelity
-- Adds first-class support for the WordPress roles the user runs in
-- production via Ultimate Member + Price by User Role:
--   shop_manager, healer, healer_wholesaler, tricia, info_member
-- Without these the sync silently collapses everyone into
-- admin/doctor/clinic/member, which means the wrong tier price shows
-- up and "info-only" members can see prices and buy buttons they
-- shouldn't.
--
-- Also creates wp_sync_warnings so a product missing its per-role
-- price in WordPress surfaces as a Trustee-visible warning instead of
-- being papered over with a hardcoded retail*0.6 / retail*0.8 margin.

ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'shop_manager';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'healer';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'healer_wholesaler';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'tricia';
ALTER TYPE "user_role" ADD VALUE IF NOT EXISTS 'info_member';

CREATE TABLE IF NOT EXISTS "wp_sync_warnings" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "category" varchar NOT NULL,
  "entity_type" varchar NOT NULL,
  "entity_id" varchar,
  "wp_entity_id" integer,
  "role" varchar,
  "message" text NOT NULL,
  "details" jsonb,
  "resolved" boolean DEFAULT false,
  "created_at" timestamp DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "wp_sync_warnings_unresolved_idx"
  ON "wp_sync_warnings" ("resolved", "created_at" DESC)
  WHERE resolved = false;

CREATE INDEX IF NOT EXISTS "wp_sync_warnings_entity_idx"
  ON "wp_sync_warnings" ("entity_type", "entity_id");
