# Runbook — PIXEL / CANVA Playwright Circuit Breaker

PIXEL is an alias for the Playwright **CANVA_AGENT** automation lane. All
PIXEL/PEXEL/CANVA tasks share one canonical circuit breaker keyed on
`CANVA_AGENT` (see `resolvePlaywrightAgentKey` in
`artifacts/api-server/src/services/playwright-circuit-breaker.ts`).

## Breaker lifecycle

The breaker has three states:

| State       | What it means                                                           | How you exit it                                                        |
|-------------|-------------------------------------------------------------------------|------------------------------------------------------------------------|
| `closed`    | Normal — Playwright runs are dispatched.                                | Stay closed unless 3 consecutive failures land.                        |
| `open`      | 3 consecutive failures tripped it. New runs are paused for 60 minutes.  | Auto-transitions to `half_open` once `pausedUntil` elapses.            |
| `half_open` | Probing — runs are allowed but not yet trusted.                         | Auto-closes after `PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD` (default 2) consecutive successful runs. Any failure during `half_open` immediately re-opens with a fresh 60-minute cooldown. |

The Automation Health UI overlays a fourth **SNOOZED** badge on top of the
underlying state whenever `snoozedUntil > now`. SNOOZED only suppresses
Trustee/email alerts — execution still follows whatever the underlying
machine state allows (closed/open/half_open). The dashboard shows the
underlying breaker beneath the SNOOZED badge so you always know what's
actually happening.

The healthy-window threshold is configurable via the
`PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD` environment variable (positive
integer; defaults to `2`). Set it to `1` to restore the original
fail-fast/recover-fast behaviour.

## Operator visibility

The Automation Health dashboard's **Playwright Health** panel
(`/api/admin/agents/playwright-health`) surfaces, per canonical agent:

- Current state badge (`CLOSED`, `OPEN`, `HALF-OPEN`)
- Consecutive failure count
- Recovery probe counter (e.g. `1/2`) while in `half_open`
- `pausedUntil` (cooldown end)
- Last failure timestamp
- **Last trip reason** — the error message captured at the most recent
  `closed → open` transition
- Aliases routed through the same breaker (e.g. `CANVA, PIXEL, PEXEL`)

## Manual reset (PIXEL won't recover on its own)

If PIXEL/CANVA is stuck `open` and the underlying upstream is healthy:

1. **Force-retry from the dashboard.** Click *Force unlock* on the
   `CANVA_AGENT` card, or any *Force retry* button on a stuck task. This
   hits `POST /api/admin/agents/playwright-force-retry` which:
   - Releases every distributed lock prefixed `agent-canva*`,
     `agent-pixel*`, `agent-pexel*`, `agent-canva_agent*`.
   - Calls `recordPlaywrightSuccess('CANVA_AGENT')` to clear
     `pausedAt/pausedUntil/lastTripReason` and mark the breaker `closed`.

2. **Or reset the breaker directly** (admin role required):

   ```bash
   curl -X POST -H "Cookie: $SESSION" \
     "$BASE_URL/api/admin/automation-health/agents/CANVA_AGENT/reset"
   ```

   This resets `consecutiveFailures` to 0, sets state to `closed`, and
   clears `pausedAt/pausedUntil`.

3. **Verify** by fetching the health endpoint:

   ```bash
   curl -H "Cookie: $SESSION" \
     "$BASE_URL/api/admin/agents/playwright-health" | jq '.circuits[] | select(.agent=="CANVA_AGENT")'
   ```

   Expect `state: "closed"`, `consecutiveFailures: 0`, `pausedUntil: null`.

## When to suppress alerts (instead of resetting)

If you know upstream is degraded and you do **not** want repeated open
transitions to page Trustee, snooze the alert channel without changing
the breaker behaviour:

```bash
curl -X POST -H "Cookie: $SESSION" -H "Content-Type: application/json" \
  -d '{"minutes": 60, "reason": "PIXEL upstream maintenance"}' \
  "$BASE_URL/api/admin/automation-health/agents/CANVA_AGENT/snooze"
```

`DELETE` the same path (or `POST minutes: 0`) to clear the snooze early.
The breaker will keep tripping/recovering normally; only the alert
dispatch is silenced for the snooze window.

## Why a task may stay paused even after upstream heals

- Cooldown is a fixed 60-minute window from the last open transition. If
  failures keep landing during that window the cooldown rolls forward.
- A single failed probe in `half_open` immediately re-opens with a fresh
  60-minute cooldown. If your upstream is intermittently flaky, raise
  `PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD` to require a longer healthy
  window before closing, or use the manual-reset steps above.
