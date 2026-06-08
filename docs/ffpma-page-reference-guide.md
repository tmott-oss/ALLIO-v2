# FFPMA / Allio — Per-Page Reference Guide

**For:** Michael Blake, Trustee — Forgotten Formula PMA
**App:** `artifacts/ffpma` (served at preview path `/`)
**Updated:** May 2026 — reflects the shipped, hardened app after the QA audit (#458),
the fix/remediation pass (#461), the agent→model rebalance (#459), and the
saved-conversation capability (#460).

---

## How to read this guide

This is a page-by-page reference for **every page in the dev navigation**, grouped
into the same 11 sections shown in `DevNavPanel`. For each page you get:

- **Purpose** — what the page is for.
- **Who it's for** — the role(s) that can reach it (see the role model below).
- **Features & how to use** — the controls on the page and what they do.
- **Gotchas** — known empty states, prerequisites, or things that surprise people.

### The role model (read this first)

Access is enforced by two wrappers in `App.tsx`:

- **`ProtectedRoute`** — any signed-in user. Anonymous visitors are sent to `/login`.
- **`RoleProtectedRoute`** — signed-in **and** holding one of the listed roles.

Role resolution has two important quirks:

- An **`administrator`** account (and the email `blake@forgottenformula.com`)
  resolves to **trustee**, which is allowed on **every** route. So an admin login
  is the universal key.
- A **`wholesaler`** account resolves to **clinic**, unlocking the Clinic Portal.
- There is **no** standalone `trustee` or `clinic` row in the database — those
  surfaces are reached through `administrator` (or `wholesaler` for clinic).

### Page-count note (53 → 51)

The QA audit scoped "53 pages" from the dev-nav. During remediation (#461) the
**PMA Filing** section was removed because both of its links (`/pma/portal`,
`/pma/guide`) pointed at routes that never existed. That leaves **51 live
dev-nav pages**, all documented below. (PMA filing itself still exists as a
separate jump-out app — the **Allio — PMA Filing Manager** — it was only the two
dead in-app links that were removed.)

---

## Section 1 — Public (5)

### `/` — Landing Page
- **Purpose:** Public front door for the PMA; mission, the 5R model, and calls to action.
- **Who it's for:** Everyone (no login).
- **Features & how to use:** Marketing hero and section CTAs route visitors to join
  (`/join`) or sign in (`/login`).
- **Gotchas:** None. This is the only fully public marketing surface besides `/about`'s
  shared content.

### `/about` — About / Handbook
- **Purpose:** Explains the PMA, the ecosystem, and how Allio fits together.
- **Who it's for:** Signed-in users (`ProtectedRoute`).
- **Features & how to use:** Narrative content; no interactive controls.
- **Gotchas:** Despite reading like marketing copy, it requires a login — anonymous
  hits bounce to `/login`.

### `/login` — Sign In
- **Purpose:** Authenticate with WordPress-backed credentials (email/username + password).
- **Who it's for:** Everyone.
- **Features & how to use:** Enter credentials and submit. Links to forgot-password.
  First-time members/doctors usually arrive via an emailed magic invite that
  auto-authenticates, so they may never see this form.
- **Gotchas:** This is the WordPress login (`WPLoginPage`), not a separate Allio account.

### `/join` — Join the PMA
- **Purpose:** Start membership signup.
- **Who it's for:** Everyone.
- **Features & how to use:** Immediately **redirects out** to
  `forgottenformula.com/member-signup-clinic/?clinic_id=…` (the WordPress shop),
  where tier selection, checkout, and the SignNow membership agreement happen.
- **Gotchas:** It's an external redirect (`ExternalSignupRedirect`), not an in-app
  form. A brief load delay before the redirect resolves is normal.

### `/nexus` — Formula Allio (AI hub)
- **Purpose:** The "Formula Allio" AI hub / command surface.
- **Who it's for:** Signed-in users (`ProtectedRoute`) — **not** truly public.
- **Features & how to use:** AI hub UI for interacting with Allio.
- **Gotchas:** It's grouped under "Public" in the dev-nav but is auth-required;
  anonymous users are redirected to `/login`. Treat the grouping as a label, not a
  permission.

---

## Section 2 — Products & Shopping (3)

### `/products` — Product Catalog
- **Purpose:** Browse the PMA product catalog.
- **Who it's for:** Open via the app layout (browseable), but product detail and
  cart actions require login.
- **Features & how to use:** Grid of products; click through to a detail page
  (`/products/:slug`) to add to cart.
- **Gotchas:** In the dev database the catalog is **empty**, so there's nothing to
  click. The empty state is expected dev behavior, not a bug.

### `/cart` — Shopping Cart
- **Purpose:** Review items before checkout.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Adjust quantities and proceed to checkout
  (`/checkout/success` on completion).
- **Gotchas:** Empty-cart state shows a "Browse Products" CTA when there's nothing in it.

### `/orders` — Order History
- **Purpose:** See past orders and their status.
- **Who it's for:** Signed-in users.
- **Features & how to use:** List of orders with status and details.
- **Gotchas:** Empty-history state shows a "Start Shopping" CTA when no orders exist.

---

## Section 3 — Training & Education (5)

### `/training` — Training Center
- **Purpose:** Structured training modules (e.g., FF PMA 2026 Protocol curriculum).
- **Who it's for:** Signed-in users.
- **Features & how to use:** Browse modules; open one (`/training/:id`) to work through it.
- **Gotchas:** Doctor onboarding leans on this curriculum.

### `/quizzes` — Quizzes
- **Purpose:** Knowledge checks tied to training.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Open a quiz (`/quizzes/:id`) and complete it; results feed
  certification.
- **Gotchas:** None notable.

### `/library` — Content Library
- **Purpose:** Reference content and documents.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Browse items; open one (`/library/:id`) for detail.
- **Gotchas:** None notable.

### `/protocols` — Protocol Library
- **Purpose:** Browse standardized healing protocols.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Read-only protocol references; the **build/assemble**
  workflow lives separately at `/protocol-assembly`.
- **Gotchas:** Don't confuse this catalog with Protocol Assembly (the generator).

### `/programs` — Programs
- **Purpose:** Multi-step healing/education programs.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Browse programs; open one (`/programs/:slug`) for detail.
- **Gotchas:** None notable.

---

## Section 4 — Resources & Tools (9)

### `/resources` — Resources Hub
- **Purpose:** Launcher for the specialist clinical tools below.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Tiles link to each tool.
- **Gotchas:** None — the earlier intermittent bounce-to-login (auth race) was
  addressed in #461.

### `/resources/peptide-console` — Peptide Console
- **Purpose:** Deep peptide/bioregulator guidance — stacking, dosing, mechanisms.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Query peptides; PARACELSUS-backed knowledge supports
  protocol decisions.
- **Gotchas:** None notable.

### `/resources/dosage-calculator` — Dosage Calculator
- **Purpose:** Compute dosing.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Enter inputs to get calculated dosages.
- **Gotchas:** Clinical judgment still required; it's a calculator, not a prescription.

### `/resources/ecs-tool` — ECS Tool
- **Purpose:** Endocannabinoid-system assessment with pharmacokinetic profiles and a
  CYP450 interaction map.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Run the assessment to view PK profiles and safety/risk and
  interaction output.
- **Gotchas:** None notable.

### `/resources/ligand-calculator` — ECS Ligand Calculator
- **Purpose:** Ligand-level calculations for the ECS workflow.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Enter ligand parameters to calculate.
- **Gotchas:** Companion to the ECS Tool.

### `/resources/blood-samples` — Blood Microscopy Sample Library
- **Purpose:** Reference library of live-blood-analysis sample imagery.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Browse annotated sample images for comparison/teaching.
- **Gotchas:** This is a reference library; the analysis upload tool is `/blood-analysis`.

### `/resources/marketing-studio` — Marketing Studio
- **Purpose:** Marketing asset creation/management.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Produce/manage marketing collateral.
- **Gotchas:** None notable.

### `/resources/asset-gallery` — Asset Gallery
- **Purpose:** Browse generated/stored brand and media assets.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Browse and reuse assets. (Also reachable at `/asset-gallery`.)
- **Gotchas:** Two paths resolve to the same gallery.

### `/video-studio` — Video Production Studio
- **Purpose:** Produce video content.
- **Who it's for:** **Admin / Trustee only** (`RoleProtectedRoute`).
- **Features & how to use:** Video production workflow; the editor lives at
  `/video-editor`.
- **Gotchas:** Members/doctors are correctly blocked here.

---

## Section 5 — Member Area (3)

### `/member` — Member Dashboard
- **Purpose:** A member's home — active protocols, assigned doctor, agreement prompts.
- **Who it's for:** Signed-in users (members). `/dashboard` renders the same page.
- **Features & how to use:** View protocol status and jump to training/support.
- **Gotchas:** If the membership agreement isn't signed yet, an agreement prompt appears.

### `/member-onboarding` — Member Onboarding
- **Purpose:** First-run onboarding flow for new members.
- **Who it's for:** Signed-in users (members).
- **Features & how to use:** Step through onboarding; the member-agreement submit path
  was aligned in #461 so member-role users can complete it.
- **Gotchas:** Sparse for accounts that have already onboarded — there's nothing left to do.

### `/contracts` — My Contracts
- **Purpose:** A member's agreements and their signing status.
- **Who it's for:** Signed-in users.
- **Features & how to use:** View contracts; open one to sign (`/contracts/:id/sign`)
  via SignNow.
- **Gotchas:** Empty list (`[]`) is normal when no contracts are assigned. SignNow
  signing binds the signer to the authenticated user (hardened in #461), so non-admins
  can only sign their own.

---

## Section 6 — Clinic Portal (4)

> All four require **admin or clinic** (`RoleProtectedRoute`). A `wholesaler`
> account resolves to `clinic`.

### `/clinic` — Clinic Dashboard
- **Purpose:** A clinic's home overview.
- **Features & how to use:** Summary of the clinic's members and activity.
- **Gotchas:** "No members yet" empty state for a fresh clinic.

### `/clinic/members` — Clinic Members
- **Purpose:** The clinic's member directory and stats.
- **Features & how to use:** Browse members; review per-clinic stats.
- **Gotchas:** None notable (empty directory when no members are enrolled).

### `/clinic/iv-program` — IV Therapy Program
- **Purpose:** IV therapy protocol resources for the clinic.
- **Features & how to use:** Protocol cards for IV programs.
- **Gotchas:** None notable.

### `/clinic/contracts` — Clinic Contracts
- **Purpose:** Contract management at the clinic level.
- **Features & how to use:** Review/manage clinic agreements.
- **Gotchas:** "No Clinics Found" empty state when none are configured. (Separately,
  `/clinic/pma-network` exists for the PMA network view but isn't in the dev-nav.)

---

## Section 7 — Doctor Portal (4)

### `/doctors` — Doctor Portal Dashboard
- **Purpose:** A physician's home — protocols, training, member management.
- **Who it's for:** **Admin / Doctor** (`RoleProtectedRoute`).
- **Features & how to use:** Entry point to downline, member management, and protocol tools.
- **Gotchas:** None notable.

### `/doctor/signup` — Doctor Agreement / Signup
- **Purpose:** Doctor onboarding agreement (SignNow).
- **Who it's for:** Signed-in users (`ProtectedRoute`).
- **Features & how to use:** Renders the agreement and submits via SignNow.
- **Gotchas:** **Fixed in #461.** The page previously 403'd (it called an admin-only
  SignNow status endpoint) and never rendered; the status endpoint now accepts any
  authenticated user and the doctor-agreement submit accepts admin/trustee/doctor.

### `/doctor/downline` — Referral Network (Downline)
- **Purpose:** A doctor's referral/downline tracking.
- **Who it's for:** **Admin / Doctor** (`RoleProtectedRoute`).
- **Features & how to use:** View the referral tree and downline performance.
- **Gotchas:** Depends on `/api/doctor/referral`, whose role check was corrected in #461.

### `/doctor-network` — Doctor Network
- **Purpose:** Network-wide doctor view.
- **Who it's for:** Signed-in users (`ProtectedRoute`).
- **Features & how to use:** Dashboard of the doctor network.
- **Gotchas:** The referral data feed (`/api/doctor/referral`) returned `403` before
  #461; the role check was widened to admin/trustee/doctor so data now loads.

---

## Section 8 — Support & Chat (3)

> Saved-conversation note (#460): chats here are **persistent**. Each thread is saved,
> auto-titled from the first message, and listed in a history sidebar, so members can
> resume where they left off. The full thread is re-sent to the agent every turn to
> keep context across sessions.

### `/support` — Support Hub
- **Purpose:** Member-facing support with the Support Division specialists.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Pick a specialist (DIANE, PETE, SAM, PAT, MAX-MINERAL,
  ALLIO-SUPPORT, DR-TRIAGE, CHIRO) and chat; switch between saved conversations in the
  sidebar.
- **Gotchas:** Support specialists run on Google Gemini (member-facing tier); DR-TRIAGE
  runs on Claude for clinical reasoning depth.

### `/chat` — Chat
- **Purpose:** General chat interface.
- **Who it's for:** Signed-in users.
- **Features & how to use:** Start or resume a conversation.
- **Gotchas:** "No conversations yet" empty state for a new account.

### `/diane` — Diane (Nutrition AI)
- **Purpose:** Dedicated nutrition/dietetics agent (candida, keto, alkaline, etc.).
- **Who it's for:** Signed-in users.
- **Features & how to use:** Chat with DIANE; saved Diane conversations appear in a
  history sidebar.
- **Gotchas:** Diane has her own conversation store separate from the general Support
  threads. (Admins have a management view at `/admin/diane`.)

---

## Section 9 — Admin (9)

> All `/admin/*` pages require **admin** (`RoleProtectedRoute`). `/dashboard` is the
> exception — it's a `ProtectedRoute` that renders the member home.

### `/admin` — Admin Dashboard
- **Purpose:** Administrative overview/control center.
- **Features & how to use:** Entry point to the admin tools below.
- **Gotchas:** None notable.

### `/admin/ai-infrastructure` — AI Infrastructure
- **Purpose:** View AI provider/model infrastructure and health.
- **Features & how to use:** Inspect provider status and the agent→model lineup.
- **Gotchas:** This reflects the live agent registry, which is authoritative over any
  static docs.

### `/admin/diane` — Diane Admin
- **Purpose:** Manage the Diane agent (knowledge/config).
- **Features & how to use:** Administer Diane's behavior and content.
- **Gotchas:** Distinct from the member-facing `/diane`.

### `/admin/sync` — Sync
- **Purpose:** Data sync operations (e.g., WordPress/member sync).
- **Features & how to use:** Trigger/monitor syncs.
- **Gotchas:** None notable.

### `/admin/members` — Member Management
- **Purpose:** Admin view of all members with stats.
- **Features & how to use:** Browse members; review counts by role and by clinic.
- **Gotchas:** **Fixed in #461.** Previously crashed with a white error boundary
  (`byClinic.map` on undefined); the stats endpoint now returns a real `byClinic`
  breakdown and the page guards it defensively.

### `/admin/clinics` — Clinics
- **Purpose:** Admin view of clinics.
- **Features & how to use:** Browse/manage clinics.
- **Gotchas:** Backed by the clinics endpoint (`/api/clinics`); a fresh DB shows an
  empty list.

### `/admin/clinic-nodes` — Clinic Nodes
- **Purpose:** Admin view of clinic nodes in the network.
- **Features & how to use:** Inspect clinic-node records.
- **Gotchas:** None notable.

### `/admin/backoffice` — Backoffice
- **Purpose:** Back-office administrative operations.
- **Features & how to use:** Internal admin tooling.
- **Gotchas:** None notable.

### `/dashboard` — Dashboard (alias)
- **Purpose:** Convenience route that renders the **member home** (`MemberHomePage`).
- **Who it's for:** Signed-in users (`ProtectedRoute`) — not admin-gated despite living
  in this section.
- **Features & how to use:** Same as `/member`.
- **Gotchas:** It's grouped under Admin in the dev-nav but is just an alias for the
  member dashboard.

---

## Section 10 — Trustee Command (6)

> All require **admin or trustee** (`RoleProtectedRoute`).

### `/trustee` — Trustee Command Center
- **Purpose:** The Trustee's top-level control center.
- **Features & how to use:** Hub for the items below plus the Agent Network tab.
- **Gotchas:** None notable.

### `/trustee/pending-implementations` — Pending Implementations
- **Purpose:** Review work the agent network has queued for implementation.
- **Features & how to use:** Approve/inspect pending implementation items.
- **Gotchas:** None notable.

### `/trustee/contract-review` — Contract Review
- **Purpose:** SENTINEL-led multi-agent legal review of contracts.
- **Features & how to use:** Review SENTINEL + Legal Division output on contracts.
- **Gotchas:** A brief initial spinner while the review loads is normal.

### `/trustee/agent-proposals` — Agent Proposals
- **Purpose:** Proposals raised by agents for Trustee decision.
- **Features & how to use:** Review and act on agent proposals.
- **Gotchas:** None notable.

### `/trustee/artifact-flags` — Artifact Flags
- **Purpose:** Flags raised against generated artifacts.
- **Features & how to use:** Triage flagged artifacts.
- **Gotchas:** None notable.

### `/trustee/agents` — Agent Activity Dashboard
- **Purpose:** Full agent activity log and per-agent health.
- **Features & how to use:** Filter activity (1h/6h/24h/3d/7d), drill into tasks, and
  check each agent's operational state across all 47 agents/7 divisions.
- **Gotchas:** Trustee/Admin only. This is the live view that the static Agent Network
  Guide describes.

---

## Section 11 — PMA Filing (removed)

The dev-nav previously listed two PMA Filing links — `/pma/portal` and `/pma/guide` —
but **no routes were ever defined** for them, so they rendered the NotFound page.
**Both were removed in #461.** PMA filing still happens in the standalone **Allio — PMA
Filing Manager** app (a separate jump-out artifact), and `/clinic/pma-network` exists in
the router for the clinic-side PMA network view (it just isn't a dev-nav entry).

---

## Appendix — Pages that exist in the router but aren't dev-nav entries

These are reachable in the app (deep links, detail pages, or role surfaces) but are not
listed in the dev-nav's "53": `/wp-login`, `/forgot-password`, `/reset-password/:token`,
`/guest-shop`, `/intake`, `/legal/:slug`, `/products/:slug`, `/programs/:slug`,
`/checkout/success`, `/contracts/:id/sign`, `/clinic/pma-network`,
`/resources/detox-protocols`, `/resources/compound-interactions`,
`/resources/protocol-builder`, `/resources/testing-hub`, `/resources/research/:slug`,
`/asset-gallery`, `/video-editor` (+`/:videoId`), `/training/:id`, `/protocol-assembly`,
`/library/:id`, `/quizzes/:id`, `/verify` (+`/:code`), `/doctor-interest`,
`/doctor-pitch`, `/membership/success`, `/my-account`, `/clinic-locator`,
`/trustee/action-center`, `/frequency-library`, `/plasma-device`, `/pulsedtech-kb`,
`/blood-analysis`, `/vitality-assessment`, `/doctor/members/:patientId/ecs-profile`.

These are intentionally out of the "53 pages" scope but are noted here so the guide is
complete and nothing reads as missing.
