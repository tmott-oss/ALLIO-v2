---
name: Training content endpoint selects all columns
description: Why any new column on training_module_sections (or sibling content tables) needs a boot-time ALTER ensure, not just a schema edit.
---

# training_module_sections select-* fragility

The `/api/training/modules/:moduleId/content` endpoint reads sections with a
plain `db.select().from(trainingModuleSections)` (no explicit column list), so
Drizzle emits every column declared in `lib/shared/src/schema.ts`. If the schema
declares a column the live DB lacks, the SELECT throws `column ... does not
exist` and **every interactive module breaks** (ECS, peptide, NuLife — not just
the one you were adding the column for), because they all hit this same endpoint.

**Why:** the LBA/NuLife seed is admin-triggered, not boot. So adding a schema
column without a boot-time DB ensure leaves a window (and prod) where the column
is in code but not in the DB, breaking unrelated modules until someone reseeds.

**How to apply:** when adding a column to any training-content table that the
content endpoints select wholesale, add an idempotent
`ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` to the api-server startup DDL
block in `artifacts/api-server/src/index.ts` (alongside the stuck-task cleanup),
in lockstep with the schema edit. Never `drizzle-kit push` — it tries to drop
unrelated `*_archive_*` tables. (Same surgical-ALTER rule as the
`training_tracks.department` gotcha.)
