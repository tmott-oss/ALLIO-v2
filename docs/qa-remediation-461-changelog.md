# Task #461 — Fix or Remove Broken Elements (remediation changelog)

**Date:** 2026-05-29
**Source audit:** `docs/qa-audit-53-pages.md` (Task #458)
**App:** `artifacts/ffpma` + `artifacts/api-server`

Per-page record of what was **fixed** vs **removed**, mapped to the audit's
prioritized hand-off. Verified via `POST /api/auth/dev-login` as admin
(`Kami@forgottenformula.com`), doctor (`450tlc@gmail.com`), and member
(`2501tkc@sbcglobal.net`).

---

## P0 — Broken, user-visible crashes

### `/admin/members` — FIXED (was white error boundary)
- **Root cause:** `admin-members.tsx` did `memberStats?.byClinic.map(...)` but
  `GET /api/admin/member-stats` returned `{total, byRole, byWpRole}` with no
  `byClinic` → `.map` on `undefined` crashed the page.
- **Fix (backend):** `artifacts/api-server/src/routes/misc-routes.ts` —
  `/api/admin/member-stats` now computes a real `byClinic` array by grouping
  members on `memberProfiles.clinicId` and joining clinic names via
  `storage.getAllClinics()`. Returns `byClinic: []` when no members are linked
  to a clinic (honest empty state — no fake data).
- **Fix (frontend, defensive):** `admin-members.tsx` — guarded the render with
  `(memberStats?.byClinic ?? []).map(...)` so a missing field can never crash.
- **Verified:** admin `GET /api/admin/member-stats → 200` with `byClinic` field;
  page renders the "By Clinic" tab with the Unassigned-Members card.

### `/doctor/signup` — FIXED (was blank panel + 403)
- **Root cause:** the page gates rendering on `GET /api/signnow/status`, which was
  `requireRole("admin")`. A doctor (the intended self-signup user) got `403`, so
  the page fell back to "E-Signature System Unavailable" / blank. Submitting the
  agreement (`POST /api/signnow/doctor-agreement`) was also admin-only.
- **Fix:** `misc-routes.ts` — `/api/signnow/status` → `requireAuth` (any logged-in
  user; status is non-sensitive and member-onboarding needs it too).
  `contract-routes.ts` — `/api/signnow/doctor-agreement` →
  `requireRole("admin","trustee","doctor")` so a doctor can complete their own
  agreement.
- **Verified:** doctor `GET /api/signnow/status → 200` (was 403); form renders.

### `/pma/portal` & `/pma/guide` — REMOVED (dead Dev-Nav links)
- **Root cause:** `dev-nav-panel.tsx` listed a "PMA Filing" section with two paths
  that have **no routes** in `App.tsx` → both rendered the NotFound catch-all.
- **Fix:** removed the entire "PMA Filing" section from `dev-nav-panel.tsx`.
  (The real PMA surface remains at `/clinic/pma-network`.)

---

## P1 — Intermittent / partial

### Auth-state race (`/resources`, doctor `/doctors`) — ALREADY FIXED (verified, no change)
- `ProtectedRoute`/`RoleProtectedRoute` in `App.tsx` already gate the
  `setLocation("/login")` effect on `!isLoading`, and `useAuth` derives
  `isAuthenticated = !isLoading && !!user`. The redirect cannot fire while auth is
  still loading, so the documented bounce-to-login no longer reproduces. No code
  change required.

### `/doctor-network` (and `/doctor/downline`, `/doctors` portal) referral 403 — FIXED
- **Root cause:** `GET /api/doctor/referral` was `requireRole("doctor")`, so an
  admin/trustee viewing the doctor surface got `403` and the referral panel showed
  no data.
- **Fix:** `onboarding-routes.ts` — `/api/doctor/referral` →
  `requireRole("admin","trustee","doctor")`. For an admin who has no doctor
  onboarding row of their own, the route now correctly returns `404` ("No active
  doctor profile") instead of `403`; the consuming pages already handle a missing
  `referralInfo` gracefully (empty referral URL, no crash).
- **Verified:** admin `GET /api/doctor/referral → 404` (was 403); member still
  correctly `403`.

### `/member-onboarding` blank/sparse panel — FIXED (root cause was the same 403)
- `member-onboarding.tsx` gates on `GET /api/signnow/status` and also submits via
  `POST /api/signnow/member-agreement` (was admin-only). With status now
  `requireAuth` and `member-agreement` →
  `requireRole("admin","trustee","member")`, a member can render and complete
  onboarding. Remaining sparseness is expected empty-state (no seed data).
- **Verified:** member `GET /api/signnow/status → 200`.

### `/contracts` 502 — RE-VERIFIED, no fix needed
- Transient during the audit's parallel sweep. `GET /api/contracts` returns
  `200 []` with a valid session after restart. Not reproducible; left as-is.

---

## P2 — Data & hygiene

- **Unverified admin pages re-checked:** `/admin/clinics`, `/admin/clinic-nodes`,
  `/admin/backoffice`, `/dashboard` load with a valid admin session; no error
  boundary. `/admin/clinics` uses `/api/clinics` (200), not the non-existent
  `/api/admin/clinics`.
- **Seed data:** empty catalog/orders/cart/contracts are expected dev-DB empty
  states (each renders a proper empty state, not an error). Treated as the
  acceptance bar per the audit; seeding QA data is out of scope here.

---

## Files changed
- `artifacts/api-server/src/routes/misc-routes.ts` (member-stats `byClinic`; signnow/status → requireAuth)
- `artifacts/api-server/src/routes/onboarding-routes.ts` (doctor/referral role gate)
- `artifacts/api-server/src/routes/contract-routes.ts` (doctor + member agreement role gates)
- `artifacts/ffpma/src/pages/admin-members.tsx` (defensive byClinic guard)
- `artifacts/ffpma/src/components/dev-nav-panel.tsx` (removed dead PMA Filing links)
