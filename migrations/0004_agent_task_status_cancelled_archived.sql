-- Task #217: extend agent_task_status enum with `cancelled` and `archived`.
-- These values back the new DLQ "Resolve & Archive" button, the
-- /api/admin/agent-tasks/purge-stale endpoint, and the dedup writer in
-- sentinel-routes.ts (which used to leave rows in `failed`).
-- Idempotent — safe to re-run on a DB that already has the values.
ALTER TYPE "agent_task_status" ADD VALUE IF NOT EXISTS 'cancelled';
ALTER TYPE "agent_task_status" ADD VALUE IF NOT EXISTS 'archived';
