---
name: OPENCLAW run-agent callbackUrl webhook
description: Durable design rules for the outbound run-callback that pushes terminal agent.run events to a caller URL.
---

# run-agent `callbackUrl` outbound webhook

A `run-agent` command may carry an optional `callbackUrl`; when set, Allio pushes
the terminal `agent.run.completed` / `agent.run.failed` event to it so the caller
need not poll the events feed.

**Non-obvious constraints (do not relax without a reason):**
- **Deliver only on a newly-inserted event.** Event emit is idempotent; gate
  delivery on the "is-new" result or a re-emit/retry double-fires the webhook.
- **Best-effort, never fatal.** A webhook failure must never fail/roll back the run.
- **Signing is fail-closed.** No `OPENCLAW_API_KEY` ⇒ skip the send, never deliver
  an unsigned (unverifiable) payload.
- **SSRF: allow public, block internal — and pin the connection.** The real target
  is a public VPS over plain **http**, so http must stay allowed (don't force https).
  Block loopback/RFC1918/link-local(169.254.169.254 metadata)/CGNAT/IPv6-ULA. The
  authoritative guard must run at the socket `lookup` so the connection dials the
  exact vetted address — a resolve-then-fetch leaves a DNS-rebinding/TOCTOU hole.
  **Why:** a code review rejected the first cut because `fetch` re-resolved after
  the check.
- **Consequence for tests:** a loopback happy-path E2E is impossible by design;
  test the signed path via an injected transport seam and test the lookup guard
  with IP literals (no network).
