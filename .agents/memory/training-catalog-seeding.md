---
name: Training catalog seeding & certification
description: Non-obvious gotchas when seeding ALLIO/FFPMA college training tracks so they can award certificates.
---

# Training catalog seeding & certification

## track_modules has no unique constraint — onConflictDoNothing is a no-op for links
`track_modules` (lib/shared/src/schema.ts) is keyed only by a UUID `id`; there is NO
unique constraint on `(track_id, module_id)`. So any seed that links modules with
`db.insert(trackModules).values(...).onConflictDoNothing()` inserts a DUPLICATE row on
every startup — no conflict ever fires. This silently inflated one track to thousands of
duplicate links (breaking the data-derived module count) before it was caught.
**How to apply:** when linking modules in a seed, guard each insert with an existence
check (`select ... where trackId=.. AND moduleId=.. limit 1`) instead of relying on
`onConflictDoNothing`. Real fix would be a DB unique index on `(track_id, module_id)`.

## A track row can exist with zero module links (seed creates modules but never links)
Some older seeds upsert the track + modules but omit the `track_modules` link step
entirely, so the track shows 0 modules and cannot award a certificate. Always verify a
track has required `track_modules` links, not just that its modules exist.

## Dev DB schema drift: training_tracks.department
`schema.ts` defines `training_tracks.department`, but a long-lived dev DB may lack the
column (drift). Seeds that set `department` (the college-track helper + the
assign-track-departments seed) then fail **non-fatally** at startup, leaving those
tracks unseeded — while a FRESH prod DB (created from schema.ts) works fine. Symptom:
`column "department" of relation "training_tracks" does not exist` + `N/14 succeeded`.
Fix in dev: `ALTER TABLE training_tracks ADD COLUMN IF NOT EXISTS department varchar;`
then restart so seeds re-run.

## Startup PMA-compliance scanner gates seed text
`artifacts/api-server/src/index.ts` runs a startup scan over a hardcoded `scanTargets`
list (includes several seed files, e.g. `add-quizzes-to-all-modules.ts`,
`ancient-medicine-training-seed.ts`). It flags PMA-forbidden words (see
`lib/shared/src/pma-language.ts` PMA_TERMS — `patient`, `treatment`, `diagnosis`,
`cure`, `prescribe`, …). Any user-facing seed text (quiz questions/answers, descriptions)
must use PMA language ("member" not "patient", "protocol" not "treatment"), or the boot
logs a violation. `codeLineSkip` exempts code-shaped lines but not plain string content.

## Per-module quiz/instructor backfill
`add-quizzes-to-all-modules.ts` is the idempotent backfill that gives every module a
required quiz (>=80% passing) + instructor attribution by category. It is registered in
the startup `seedSteps` (index.ts) AFTER 'Track Departments'. Re-running is safe: it skips
modules that already have quizzes, only raises sub-80 passing scores, and only fills null
instructors. The cert endpoint (`training-routes.ts`) hardcodes PASSING_SCORE=80 and skips
modules with no required quiz, so every required module needs a required quiz to gate certs.
