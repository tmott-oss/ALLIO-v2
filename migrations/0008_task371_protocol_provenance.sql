-- Task #371: Record real citations and agent versions on every
-- generated protocol.
--
-- Adds a real `version` + `released_at` to agent_registry (so the
-- provenance expander can show a meaningful version label instead of
-- one synthesized from updated_at), and stamps the agent + version
-- that produced each protocol on the generated_protocols row itself.
-- Citations are written into the protocol JSON by the generator, so
-- no schema change is required for those.
--
-- All columns are nullable for backward compatibility with historical
-- rows. Idempotent — safe to re-run.
ALTER TABLE "agent_registry"
  ADD COLUMN IF NOT EXISTS "version" varchar,
  ADD COLUMN IF NOT EXISTS "released_at" timestamp;

ALTER TABLE "generated_protocols"
  ADD COLUMN IF NOT EXISTS "generated_by_agent_id" varchar(100),
  ADD COLUMN IF NOT EXISTS "generated_by_version" varchar(100);
