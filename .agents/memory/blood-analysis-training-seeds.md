---
name: Blood-analysis (LBA / NuLife) training seeds
description: How the LBA-family training content is seeded, trigger path, idempotency keying, and the department-column gotcha.
---

# Blood-analysis training seeds (LBA cert + NuLife Sciences)

## Trigger path — NOT boot auto-seed
The LBA-family content (FFPMA `track-lba-practitioner`, NuLife Live Blood + Dry Blood/OST,
and the NuLife/LBA blood-sample reference libraries) is seeded ONLY via the admin endpoint
`POST /api/admin/seed/lba-certification` (requireRole admin/trustee). It is deliberately NOT
in the boot `seedSteps` list in `index.ts` (which only runs ECS/Peptide/.../college tracks +
Track Departments). The college tracks (Nutrition, Microbiome, Holistic) ARE in boot; the LBA
family is admin-triggered. Any new LBA-family content should follow the admin-endpoint pattern,
not boot.
**Why:** consistency — LBA cert was already admin-only; adding NuLife to boot would diverge.

## Idempotency keying
NuLife tracks/modules use auto-generated UUID ids (no stable string id), so the seed matches
existing rows by **unique slug**, then rebuilds all child content keyed by slug-derived stable
ids: `quizId = quiz-${moduleSlug}`, questionId = `${quizId}-q${n}`. Sections/keyPoints/quiz/
trackModules/achievements are torn down and rebuilt every run. Achievements must be built
AFTER resolving the real track/module ids because the track-completion cert endpoint
(`POST /api/certifications/track/:trackId/complete`) matches badges by
`criteria.trackId === track.id` and requires every required module's required quiz passed
≥80 (`PASSING_SCORE`).

## department column gotcha
Catalog grouping (`training.tsx` groups tracks by `department`) depends on
`training_tracks.department`. The column is declared in `lib/shared/src/schema.ts` but a dev DB
may lack it. Do NOT `drizzle-kit push` to fix one column — push tries to drop unrelated
`*_archive_*` tables (data-loss prompt). Add the nullable column surgically instead:
`ALTER TABLE training_tracks ADD COLUMN IF NOT EXISTS department varchar;`. Both NuLife slugs and
`track-lba-practitioner` are mapped to "Live Blood Analysis" in `assign-track-departments-seed.ts`.

## Track-level final exam convention
A track can require a final certification exam by adding a quiz whose **slug** is
`${track.slug}-final-exam` (stable id `quiz-${track.slug}-final-exam`). The shared
`POST /api/certifications/track/:trackId/complete` endpoint looks this quiz up by slug AFTER the
module-quiz checks; if found, it requires a completed `quizAttempts` row with
`percentage >= passingScore` (returns 400 `finalExamRequired:true` otherwise). Tracks without
such a quiz are unaffected (college tracks, etc.) — this is the backward-compatible hook for
gating any track behind a final exam. The two NuLife tracks use it (seeded by
`nulife-certification-exam-seed.ts`, 40 Qs each, wired into the same admin endpoint).
**Why:** FFPMA LBA has its own 100-Q exam via a *separate* endpoint
(`/api/certifications/lba/complete` w/ attemptId); the NuLife tracks reuse the generic
track-complete endpoint, so the gate had to be convention-based, not a second bespoke route.

## AI grounding
The blood-analyzer prompt references findings (pteroharpen, symplast, L-form, somatid/protits)
that already exist in the NuLife + LBA blood-sample libraries; grounding flows through
`storage.searchBloodSamplesForAI`. Adding new findings means adding sample rows in the same
shape — no prompt change needed.
