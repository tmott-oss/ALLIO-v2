---
name: Adding or removing an ALLIO agent
description: The full set of surfaces that must change together when the agent roster changes, and the self-healing DB-seed behavior.
---

# Adding or removing an ALLIO agent

An agent's identity is split across several surfaces. Two guard tests enforce
some of the sync, but not all of it.

**Canonical sources (must agree, enforced by `agent-roster-sync.test.ts`):**
- `lib/shared/src/agents.ts` — runtime registry profiles (drives DB seed, chat, divisions).
- `docs/operational/agent-roster.json` — customer-facing guide / PDF source.
- The per-division count assertion inside `agent-roster-sync.test.ts` is hardcoded — update it.

**Runtime wiring:** an agent only actually runs if it has an entry in
`AGENT_MODEL_ASSIGNMENTS` (`artifacts/api-server/src/services/sentinel-orchestrator.ts`).
A profile in `agents.ts` with no assignment is "profile-only" — it shows in the
roster/seed but is never dispatched. (That's how ANTIGRAVITY and DR-BAKER were
vestigial: present in agents.ts + roster only, never wired.)

**Generated artifacts (regenerate with `pnpm run gen:agent-guide`):**
- `artifacts/ffpma/{public,dist/public}/ALLIO_Agent_Network_Guide.pdf`
- `docs/operational/agent_guide.txt`
- Guarded by `tests/agent-network-guide.test.ts` (run from repo root: `pnpm exec vitest run tests/...`).

**DB seed is self-healing.** `seedAgentRegistry()` runs on every boot. After
upserting the current roster it deactivates any `agent_registry` row whose
`agentId` is no longer in `agents.ts`. So removing an agent from the roster now
auto-corrects the live `is_active` count on the next boot/deploy — no manual
deactivation migration is needed (the old `scripts/migrations/retire-*` pattern
is obsolete for this purpose).
**Why:** the upsert path never touches `isActive`, so without the explicit
deactivation step a removed agent lingered active forever (it persisted in
production long after dev was fixed, because prod data only changes on its own
boots/deploys).
**How to apply / invariant:** the deactivation "keep set" must be the ENTIRE
roster (`agents.map(id)`), NOT filtered by `DIVISION_METADATA`. An agent in the
roster but missing division metadata is skipped by the upsert loop, yet must
never be deactivated — otherwise adding a new division without updating
`DIVISION_METADATA` would silently retire those agents. A `keepIds.length > 0`
guard prevents mass-deactivation if the roster import is ever empty.

**Production self-corrects on deploy — no operator shell needed.** Because the
seed deactivates roster-removed agents at boot, publishing the new code is
sufficient to fix prod's active count. Note `executeSql({environment:"production"})`
is SELECT-only, and prod data lags dev (reflects last deploy), so a just-retired
agent can still read `is_active=true` in prod until the next deploy runs the seed.

**Free-text count mentions** (member/doctor guides, handbook-pitch-deck slides,
prompts, `legal-documents.ts`, `herald-email-campaigns.ts`, `replit.md`) are NOT
guarded by any test.
**The drift is multi-valued, not single.** Free-text mentions of the network
total are stale at MANY different numbers simultaneously (seen: 40, 43, 45, 46,
48, 49) depending on when each file was last touched. A sweep that only fixes
"the current wrong number" misses the rest — match the whole set with a
context-anchored regex like
`/\b(40|43|45|46|48|49)\b(?=[ -](?:specialized|named|ALLIO|agent|Agent))/` and
normalize to the canonical roster count. Beware genuine non-agent numbers
("48 hours", "24-48 hours", "48 blood samples").

**Exclude dated/historical docs from count sweeps.** `docs/inhouse/*`
(abacus_orchestrator postmortem / config / ecosystem analysis) and scripts like
`notify-380.ts` describe point-in-time past states (e.g. the deprecated
43-agent abacus orchestrator, a "45/45 agents live" rebalance notice). Rewriting
their numbers falsifies the historical record — leave them. Also leave
per-provider sub-counts (e.g. "~32 agents | GPT-4o").
