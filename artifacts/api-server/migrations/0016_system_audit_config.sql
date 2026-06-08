-- Trustee-tunable system audit cadence and stale-output threshold.
-- Single-row config table (id always = 1). Defaults preserve the previous
-- hard-coded values (6h cadence / 24h stale threshold).
CREATE TABLE IF NOT EXISTS "system_audit_config" (
  "id" integer PRIMARY KEY DEFAULT 1,
  "audit_interval_hours" real NOT NULL DEFAULT 6,
  "stale_threshold_hours" real NOT NULL DEFAULT 24,
  "updated_at" timestamp NOT NULL DEFAULT now(),
  "updated_by" varchar
);

-- Seed the singleton row so reads never see an empty table.
INSERT INTO "system_audit_config" ("id", "audit_interval_hours", "stale_threshold_hours")
  VALUES (1, 6, 24)
  ON CONFLICT ("id") DO NOTHING;
