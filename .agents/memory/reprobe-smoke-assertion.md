---
name: Reprobe self-test smoke assertion
description: Why the post-merge smoke test's POST /api/sentinel/agents/health check must not wait out a full reprobe, and how it proves registration instead
---

# Reprobe route + its smoke assertion

`POST /api/sentinel/agents/health` (sentinel-routes.ts) runs
`orchestrator.reprobeAndPersist()`, which self-tests **every** agent
(~47) with a real provider round-trip each. Under workspace load this
takes **30–60s** — it is NOT a cheap call.

**`adminOrTrustee` bypasses auth for loopback** (`127.0.0.1` / `::1` /
`::ffff:127.0.0.1` → `next()`). So any request from localhost — including
the boot smoke test and local `curl` — is NOT rejected with 401; it
executes the full reprobe.

**Smoke-test implication (the trap):** the boot smoke test
(`scripts/smoke-test-boot.ts` → `assertReprobeRoute`) only wants to
confirm the route is *registered*. It originally POSTed with no token
expecting a fast 401, but because of the loopback bypass it actually
triggered the full 30–60s reprobe and timed out (30s) → recurring
post-merge failure, made flakier by anything that nudges per-agent probe
latency up. The post-merge has a tight overall budget (~240s), so simply
raising the timeout to wait out the reprobe is unsafe.

**The fix / pattern:** use a short client timeout (~5s) and treat a hang
as proof of registration — an *unregistered* route 404s instantly, while
a *registered* handler hangs running the reprobe. Outcomes: instant 404 →
FAIL; instant 200/401/403 → PASS; short-timeout hang → PASS (abandon the
request; the server finishes the reprobe in the background).
**Why:** keeps the assertion fast and within the post-merge budget while
still catching a genuinely missing route.

**Side note:** the per-agent self-test (`runAgentSelfTests`) probes each
of the 47 agents individually even when many share the same
(provider, model). Deduping probes by (provider, model) would cut reprobe
to seconds — a real future efficiency win, but it touches core self-test
logic, so it was left out of the smoke-test-only fix.
