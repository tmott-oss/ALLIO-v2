-- Adds server-instance bookkeeping for distributed lock dead-instance recovery.
-- Idempotent — safe to run repeatedly; matches the columns synced via drizzle db:push.
ALTER TABLE "agent_distributed_locks"
  ADD COLUMN IF NOT EXISTS "server_instance_id" varchar(64),
  ADD COLUMN IF NOT EXISTS "server_pid" integer,
  ADD COLUMN IF NOT EXISTS "heartbeat_at" timestamp DEFAULT now();

CREATE INDEX IF NOT EXISTS "agent_distributed_locks_heartbeat_idx"
  ON "agent_distributed_locks" ("heartbeat_at");

CREATE INDEX IF NOT EXISTS "agent_distributed_locks_instance_idx"
  ON "agent_distributed_locks" ("server_instance_id");
