# FFPMA / Allio — QA Audit of the 53 Dev-Nav Pages

**Task:** #458 — QA audit all 53 pages (verification & reporting ONLY; no fixes).
**Date:** 2026-05-29
**App under test:** `artifacts/ffpma` (served at preview path `/`), shared dev database.
**Auditor:** Replit Agent (browser-based test sweep + static/API verification).

> Scope note: "53 pages" = the route list rendered by `DevNavPanel`
> (`artifacts/ffpma/src/components/dev-nav-panel.tsx`), grouped into 11 sections.
> This audit does **not** fix anything. All remediation belongs to downstream
> **Task #461 (Fix or remove broken elements)**. The prioritized list at the
> bottom is the hand-off for that task.

---

## Methodology

- **Auth for tests:** `POST /api/auth/dev-login {email}` logs in as any existing
  user (`artifacts/api-server/src/working-auth.ts:428`). Verified working.
- **Role model:** `RoleProtectedRoute` (`App.tsx:151`) resolves the user's role;
  any `administrator` (and the email `blake@forgottenformula.com`) resolves to
  `trustee`, which is allowed on **every** route. So the admin account
  `Kami@forgottenformula.com` was used as the universal sweep account, and
  member / doctor / wholesaler accounts were used for role-gating checks.
- **Test accounts (all `approved`):**
  - admin: `Kami@forgottenformula.com` (administrator)
  - member: `2501tkc@sbcglobal.net`
  - doctor: `450tlc@gmail.com`
  - wholesaler→clinic: `Kamibroom@yahoo.com`
  - info-only member: `Brink_TL@yahoo.com`
- **Note on roles:** there is **no** `trustee` or `clinic` role in the DB.
  Trustee pages are reached via `administrator`/blake; clinic pages via
  `administrator` or a `wholesaler` (resolves to `clinic`).

### Verdict legend
- **PASS** — page renders intended content; primary feature usable.
- **PARTIAL** — renders but with a real gap (empty/blank panel, intermittent
  error, no data to exercise the feature).
- **BROKEN** — error boundary, HTTP 5xx page, blank/stuck spinner, or 403.
- **DEAD-LINK** — Dev-Nav link points to a path with no matching route → NotFound.
- **BLOCKED (expected)** — role gate correctly denies access.
- **NOT VERIFIED** — could not be browser-confirmed this pass (test-iteration
  cap); status inferred from code / API only. Flagged for re-test.

---

## Summary

| Metric | Count |
|---|---|
| Pages in scope | 53 |
| PASS | 39 |
| PARTIAL | 4 |
| BROKEN | 3 |
| DEAD-LINK | 2 |
| NOT VERIFIED (re-test) | 5 |

**Headline issues:**
1. `/admin/members` **crashes** (white error boundary) — `byClinic.map` on undefined.
2. `/doctor/signup` **broken** — blank panel + `403 Forbidden`.
3. `/pma/portal` & `/pma/guide` are **dead Dev-Nav links** (no routes defined).
4. Intermittent **auth-state race**: valid sessions sometimes bounce to `/login`
   on direct navigation (seen on `/resources` and during doctor role-gating).
5. Several pages render correctly but have **no seed data** (empty catalog,
   empty orders/cart/contracts), so primary features can't be exercised.

---

## Section 1 — Public (5)

| Path | Verdict | Detail |
|---|---|---|
| `/` | PASS | Landing page renders; CTAs present. |
| `/about` | PASS | Handbook/about content renders. |
| `/login` | PASS | Login form renders (Email/Username + Password). Not submitted. |
| `/join` | PASS | Redirects externally to `forgottenformula.com/member-signup-clinic/?clinic_id=4` (expected — `ExternalSignupRedirect`). Initial load timeout but resolves. |
| `/nexus` | PASS (admin) | Formula Allio AI hub renders. **Note:** `/nexus` is grouped under "Public" in Dev-Nav but is a `ProtectedRoute` — anonymous users are redirected to `/login`. Minor mis-categorization. |

## Section 2 — Products & Shopping (3)

| Path | Verdict | Detail |
|---|---|---|
| `/products` | PARTIAL | Catalog renders but is **empty** (no products in dev DB); could not exercise product click / add-to-cart. |
| `/cart` | PASS | Empty-cart state with "Browse Products" CTA. |
| `/orders` | PASS | Empty order-history state with "Start Shopping" CTA. |

## Section 3 — Training & Education (5)

| Path | Verdict | Detail |
|---|---|---|
| `/training` | PASS | Training center renders. |
| `/quizzes` | PASS | Quizzes render. |
| `/library` | PASS | Content library renders. |
| `/protocols` | PASS | Protocol library renders. |
| `/programs` | PASS | Programs render. |

## Section 4 — Resources & Tools (9)

| Path | Verdict | Detail |
|---|---|---|
| `/resources` | PARTIAL | Renders for authenticated users, but during the sweep it **intermittently redirected to `/login` despite a valid admin session** (auth-state race — it's a `ProtectedRoute`, `App.tsx:367`). Re-verify after race fix. |
| `/resources/peptide-console` | PASS | Peptide console renders. |
| `/resources/dosage-calculator` | PASS | Calculator interface renders. |
| `/resources/ecs-tool` | PASS | ECS assessment tool renders. |
| `/resources/ligand-calculator` | PASS | ECS ligand calculator renders. |
| `/resources/blood-samples` | PASS | Blood microscopy sample library renders. |
| `/resources/marketing-studio` | PASS | Marketing studio renders. |
| `/resources/asset-gallery` | PASS | Asset gallery renders. |
| `/video-studio` | PASS | Video production studio renders. |

## Section 5 — Member Area (3)

| Path | Verdict | Detail |
|---|---|---|
| `/member` | PASS | Member dashboard renders (active protocols, agreement prompt). |
| `/member-onboarding` | PARTIAL | Onboarding shell renders but the **main panel is blank/sparse** (no error boundary). Needs content/data review. |
| `/contracts` | PARTIAL | During the sweep returned an **HTTP 502 page**; however the backing endpoint `/api/contracts` returns `200 []` with a valid session, so the 502 was likely transient (server churn during parallel testing). **Re-verify.** |

## Section 6 — Clinic Portal (4)

| Path | Verdict | Detail |
|---|---|---|
| `/clinic` | PASS | Clinic dashboard renders ("No members yet" empty state). |
| `/clinic/members` | PASS | Members dashboard with stats + directory. |
| `/clinic/iv-program` | PASS | IV therapy program with protocol cards. |
| `/clinic/contracts` | PASS | Clinic contracts page ("No Clinics Found" empty state). |

## Section 7 — Doctor Portal (4)

| Path | Verdict | Detail |
|---|---|---|
| `/doctors` | PASS | Doctor portal dashboard renders. |
| `/doctor/signup` | **BROKEN** | Blank main content area with **`403 Forbidden`**. Page does not render its form. |
| `/doctor/downline` | PASS | Referral network UI renders. |
| `/doctor-network` | PASS | Dashboard renders, **but** `/api/doctor/referral` returns **`403`** (data not loaded; UI still renders). |

## Section 8 — Support & Chat (3)

| Path | Verdict | Detail |
|---|---|---|
| `/support` | PASS | Support hub renders. |
| `/chat` | PASS | Chat interface renders ("No conversations yet"). |
| `/diane` | PASS | Diane AI page renders (chat + knowledge UI). |

## Section 9 — Admin (9)

| Path | Verdict | Detail |
|---|---|---|
| `/admin` | PASS | Admin dashboard renders. |
| `/admin/ai-infrastructure` | PASS | Renders. |
| `/admin/diane` | PASS | Renders. |
| `/admin/sync` | PASS | Renders. |
| `/admin/members` | **BROKEN** | **White error boundary: `Cannot read properties of undefined (reading 'map')`.** Root cause: `admin-members.tsx:382` does `memberStats?.byClinic.map(...)`, but `/api/admin/member-stats` returns `{total, byRole, byWpRole}` with **no `byClinic`** field → `.map` on undefined. |
| `/admin/clinics` | NOT VERIFIED | Blocked by the `/admin/members` crash during the sweep (could not re-run due to test-iteration cap). Note: backing `/api/admin/clinics` returns **`404 ROUTE_NOT_FOUND`**; the page likely uses `/api/clinics` instead — re-test. |
| `/admin/clinic-nodes` | NOT VERIFIED | Not reached this pass. Backing `/api/clinic-nodes` returns `200`. Re-test. |
| `/admin/backoffice` | NOT VERIFIED | Not reached this pass. Re-test. |
| `/dashboard` | NOT VERIFIED | Not reached this pass. Re-test. |

## Section 10 — Trustee Command (6)

| Path | Verdict | Detail |
|---|---|---|
| `/trustee` | PASS | Trustee command center renders. |
| `/trustee/pending-implementations` | PASS | Renders. |
| `/trustee/contract-review` | PASS | Renders (brief initial spinner). |
| `/trustee/agent-proposals` | PASS | Renders (one navigation load-timeout, content present). |
| `/trustee/artifact-flags` | PASS | Renders. |
| `/trustee/agents` | PASS | Renders. |

## Section 11 — PMA Filing (2)

| Path | Verdict | Detail |
|---|---|---|
| `/pma/portal` | **DEAD-LINK** | Dev-Nav navigates here via `setLocation('/pma/portal')` (`dev-nav-panel.tsx:128`) but **no route is defined in `App.tsx`** → renders the NotFound catch-all. (Only `/clinic/pma-network` exists.) |
| `/pma/guide` | **DEAD-LINK** | Same as above (`dev-nav-panel.tsx:129`) — no matching route → NotFound. |

---

## Role-gating verification

Login as **member** (`2501tkc@sbcglobal.net`): `/member` granted; `/admin`,
`/clinic`, `/trustee`, `/doctors` correctly **BLOCKED** — as expected.

Login as **doctor** (`450tlc@gmail.com`): during the sweep `/doctors` once
**bounced to `/login`** despite a valid session (`/api/auth/dev-login` 200,
`/api/auth/user` 200). This matches the `/resources` symptom and is attributed to
the **auth-state race** (see cross-cutting issue #1), not a role-mapping bug. The
role mapping itself (`resolveAppRole`) returns `doctor` for this account. Worth a
clean re-test after the race is addressed.

Login as **wholesaler/clinic** (`Kamibroom@yahoo.com`): expected `/clinic`
granted, `/admin` blocked. Not fully re-confirmed this pass (test-iteration cap).

---

## Cross-cutting findings (apply across many pages)

1. **Auth-state race → spurious `/login` redirects.** `ProtectedRoute` /
   `RoleProtectedRoute` fire `setLocation('/login')` based on `isAuthenticated`,
   which is briefly `false` while the `useAuth` query is still loading on a fresh
   direct navigation. Result: valid sessions intermittently bounce to `/login`
   (observed on `/resources` and doctor `/doctors`). High-impact for deep links /
   refresh-on-page.
2. **Dev-Nav accuracy.** The Dev-Nav lists two routes that don't exist
   (`/pma/portal`, `/pma/guide`) and categorizes `/nexus` (auth-required) under
   "Public". The Dev-Nav is the canonical "53 pages" list, so it should match the
   real router.
3. **Empty seed data masks feature testing.** `/products`, `/cart`, `/orders`,
   `/contracts`, `/clinic*` show empty states, so primary flows (add-to-cart,
   checkout, sign contract) couldn't be exercised end-to-end. Consider seed data
   for QA, or treat empty-state rendering as the acceptance bar.
4. **403s on doctor data.** `/doctor/signup` (page) and `/api/doctor/referral`
   (data on `/doctor-network`) return `403` for an admin session — suggests a
   server-side auth/role check mismatch for the doctor surface.

---

## Prioritized remediation hand-off (for Task #461)

> Ordered by user impact. This is a report, not a fix.

### P0 — Broken, user-visible crashes
- **`/admin/members` crash.** `admin-members.tsx:382` — guard `memberStats?.byClinic`
  (it can be `undefined`) and/or have `/api/admin/member-stats` include `byClinic`.
- **`/doctor/signup` 403 / blank.** Investigate the server route returning `403`
  for the signup page so the form renders.
- **`/pma/portal` & `/pma/guide` dead links.** Either add the routes/pages or
  remove the two entries from `dev-nav-panel.tsx` (and any other nav).

### P1 — Intermittent / partial
- **Auth-state race redirects.** Don't redirect to `/login` until `useAuth`
  `isLoading` is `false` (gate the redirect effect on resolved auth). Fixes the
  `/resources` and doctor-portal bounce-to-login.
- **`/contracts` 502.** Re-verify; if reproducible, trace the failing request
  (the `/api/contracts` query itself returns `200 []`).
- **`/doctor-network` `/api/doctor/referral` 403.** Align the endpoint's role
  check with who is allowed to view the doctor network.
- **`/member-onboarding` blank main panel.** Populate / fix the empty content area.

### P2 — Data & hygiene
- **Re-test the 4 unverified admin pages** (`/admin/clinics`,
  `/admin/clinic-nodes`, `/admin/backoffice`, `/dashboard`) and confirm
  `/admin/clinics` uses a valid endpoint (`/api/admin/clinics` is `404`).
- **Dev-Nav cleanup**: move `/nexus` out of "Public" (or note it requires auth).
- **Seed QA data** for products/orders/contracts so storefront and signing flows
  can be exercised end-to-end.

---

## Verification gaps (honesty log)

- Browser testing is capped at 10 iterations per session; this was reached, so the
  last 4 admin pages and the wholesaler/clinic role re-check are **NOT VERIFIED**
  by browser this pass. Their backing endpoints were probed via `curl` where noted.
- `/products` add-to-cart and checkout/contract-signing flows were not exercised
  end-to-end due to empty seed data.
- The `api-server:smoke-boot` workflow is failing on a pre-existing Postgres enum
  issue unrelated to this audit; it produced console noise but did not affect the
  page sweep.
