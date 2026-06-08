---
name: agent-work-queue drain (drainOnce) correctness
description: Two non-obvious invariants the work-queue drain must keep, so OPENCLAW run-agent + "run the whole team" broadcasts actually start every agent without leaking advisory locks.
---

# agent-work-queue drain (`drainOnce`) correctness

The OPENCLAW work-queue is the network's only execution path; non-SCOUT agents bridge
into the real task engine (`createAgentTask` → `executeAgentTask`). `drainOnce` claims
queued rows under a per-agent Postgres advisory lock so two drains never run the same
agent. Two invariants are easy to break and were both fixed here:

## 1. Scan a priority batch, claim the first lockable row — never re-select the single top row
**Rule:** `drainOnce` must `SELECT ... LIMIT <drainLimit>` (a batch) and walk it to claim
the first row whose agent advisory lock it can take. It must NOT select only the top-1
row and `continue` when that row's lock is held.
**Why:** A top-1 select re-picks the SAME locked row every loop iteration, so one busy
agent starves all other queued agents for the whole drain. That silently breaks the
"run the whole team" broadcast — N agents enqueue but most never start under any lock
contention. In isolation top-1 happens to work (distinct agents, sequential), which
hides the bug until two drains overlap.
**How to apply:** Any change to the claim/selection logic must preserve batch-scan +
first-lockable-claim. When nothing in a pass is lockable/claimable, break (don't spin).

## 2. Acquire→claim must be in an inner try/finally — the advisory lock can leak otherwise
**Rule:** After `pg_try_advisory_lock` succeeds, the claim `UPDATE` runs inside an inner
`try/finally` with a `keepLock` flag. `keepLock` flips true ONLY on a successful claim
(ownership transfers to the outer processing try/finally, which unlocks via the saved
lockKey). The inner finally `pg_advisory_unlock`s whenever `keepLock` is false.
**Why:** Postgres advisory locks are session-scoped and survive on the pooled connection.
If the claim UPDATE throws after the lock is acquired but before the outer try/finally
owns it, the lock leaks and permanently blocks that agent — reintroducing starvation.
Covers all three paths: acquire→throw (unlock+propagate), acquire→lost-race (unlock+try
next), acquire→success (transfer+break).

## run-team self-drain
`POST /commands/run-team` enqueues one row per target then drains in PASSES
(`drainOnce` repeatedly until `picked===0`, hard-bounded by target count) so a broadcast
keeps draining its own backlog even if early passes were blocked by a concurrent drain.

**Test note:** A DB-mocked "claim UPDATE throws" leak test is the right coverage but the
worker has no mock harness and vitest runs against a shared DB where a no-op executor
would drain REAL queued rows — so that test is deferred to avoid pollution, not skipped
because it's unneeded.
