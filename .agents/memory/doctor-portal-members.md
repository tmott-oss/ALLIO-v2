---
name: Doctor portal "My Members" data model
description: How the doctor portal unifies two distinct member sources and how patient files are keyed.
---

# Doctor portal "My Members"

The portal's member list deliberately merges two independent sources, deduped by lowercased email:
- **Allio enrollments**: `member_enrollment` rows matched by the doctor's `doctorCode` (origin `allio`).
- **WordPress/WooCommerce-synced members**: `member_profiles` matched by `clinicId` OR `sponsorId == doctor's userId`, joined to `users`, excluding staff roles (doctor/admin/trustee/clinic). origin `wordpress`.

**Why:** doctors recruit members both through Allio `/join` and through WP/Woo signups; only showing one source hid half their roster. The `origin` field drives a badge in the UI.

**How to apply:** the merge + dedupe lives in `/api/doctor/members` (onboarding-routes.ts). Claiming a WP member into a clinic (member-lookup/member-add) sets `member_profiles.clinicId` + `sponsorId`, and must reject members already tied to a *different* clinic (clinic isolation).

## Trustee/admin loads "my members" via the same workflow — no clinic selector
A privileged user (trustee/admin) who owns a clinic must see THEIR clinic's members exactly like a doctor, not a global roster dump. `/api/doctor/members` resolves the caller's own clinic context from `doctorOnboarding.clinicId` OR their own `member_profiles.clinicId`, then runs the same merge. Because a trustee usually has no `doctorOnboarding` row (so no personal `doctorCode`), the Allio side is fetched by **every completed doctorCode registered to that clinicId** — otherwise the trustee would see only WP profiles and miss Allio enrollments.
**Why:** the user runs separate trustee + doctor accounts, each tied to its own clinicId/members; they explicitly did NOT want a clinic-switcher UI, just identical behavior per account.
**How to apply:** only enter the scoped path on a real association (`myDoctorCode || myClinicId`). Do NOT gate on `isPrivilegedRole && userId` — that wrongly routed clinic-less admins (who merely sponsor a few members) into a partial list instead of the intended global-roster fallback. Global roster is the fallback ONLY when there is no clinic/doctor association at all.

## Patient files are keyed by member userId, not a patientRecord row
`patient_uploads.patientRecordId` and bloodwork uploads use the member's **userId** as the key — there is no required `patient_records` row. This is why per-member uploads work for WP-synced members who never went through Allio intake.
**Why:** `GET /api/doctor/members/:id` (doctor-routes.ts) 404s when no patientRecord exists, so the history panel uses the dedicated `GET/POST /api/doctor/members/:memberId/uploads` (keyed by userId) and `/api/bloodwork/uploads/:memberId` instead. Bloodwork/lab PDFs go to `/api/bloodwork/upload` (AI analysis); general docs go to the per-member uploads route (Drive via `uploadBloodAnalysisFile`).
