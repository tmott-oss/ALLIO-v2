import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mocks (hoisted before the module under test imports). Mirrors the pattern
// in tests/circuit-breaker-snooze.test.ts.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  state: {
    selectRows: [] as any[],
    upsertCalls: [] as Array<{ values: any; set: any }>,
    insertCalls: [] as Array<{ table: any; values: any }>,
  },
}));

const sendToTrusteeMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("../artifacts/api-server/src/services/openclaw", () => ({
  sendToTrustee: sendToTrusteeMock,
}));

vi.mock("../artifacts/api-server/src/index", () => ({
  log: vi.fn(),
}));

vi.mock("../artifacts/api-server/src/db", () => {
  const makeInsertChain = (table: any, values: any) => {
    mocks.state.insertCalls.push({ table, values });
    const settled = Promise.resolve(undefined);
    return {
      onConflictDoUpdate: vi.fn(async ({ set }: { set: any }) => {
        mocks.state.upsertCalls.push({ values, set });
      }),
      then: settled.then.bind(settled),
      catch: settled.catch.bind(settled),
      finally: settled.finally.bind(settled),
    };
  };

  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => mocks.state.selectRows),
        })),
      })),
    })),
    insert: vi.fn((table: any) => ({
      values: vi.fn((values: any) => makeInsertChain(table, values)),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => undefined),
      })),
    })),
  };
  return { db: dbMock };
});

import { recordPlaywrightSuccess } from "../artifacts/api-server/src/services/playwright-circuit-breaker";

beforeEach(() => {
  mocks.state.selectRows = [];
  mocks.state.upsertCalls.length = 0;
  mocks.state.insertCalls.length = 0;
  sendToTrusteeMock.mockClear();
});

async function waitForCalls(mock: { mock: { calls: any[] } }, count: number, timeoutMs = 500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (mock.mock.calls.length >= count) return;
    await new Promise((r) => setTimeout(r, 5));
  }
}

describe("recordPlaywrightSuccess recovery alerts", () => {
  it("dispatches exactly one Trustee recovery alert with severity 'normal' on open→closed transition", async () => {
    const pausedAt = new Date(Date.now() - 5 * 60 * 1000); // 5 minutes ago
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 3,
        state: "open",
        pausedAt,
        pausedUntil: new Date(Date.now() + 55 * 60 * 1000),
        lastFailureAt: pausedAt,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: pausedAt,
      },
    ];

    await recordPlaywrightSuccess("RUPA_HEALTH_AGENT");

    await waitForCalls(sendToTrusteeMock, 1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);

    const [agentTag, msg, severity] = sendToTrusteeMock.mock.calls[0];
    expect(agentTag).toBe("PLAYWRIGHT-CIRCUIT-BREAKER");
    expect(severity).toBe("normal");
    expect(msg).toContain("BACK ONLINE: RUPA_HEALTH_AGENT");
    expect(msg).toContain("Previous state: open");
    expect(msg).toContain("Downtime:");
    expect(msg).toContain(pausedAt.toISOString());
  });

  it("dispatches a recovery alert on half_open→closed transition", async () => {
    const pausedAt = new Date(Date.now() - 90 * 1000);
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 3,
        state: "half_open",
        // Task #218: half_open requires PLAYWRIGHT_RECOVERY_SUCCESS_THRESHOLD
        // (default 2) consecutive successful probes before fully closing.
        // Seed with threshold-1 so the next success crosses the line and
        // dispatches the recovery alert this test asserts on.
        halfOpenSuccesses: 1,
        pausedAt,
        pausedUntil: new Date(Date.now() - 1000),
        lastFailureAt: pausedAt,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        lastTripReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightSuccess("PRESENTATION_PDF");

    await waitForCalls(sendToTrusteeMock, 1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendToTrusteeMock.mock.calls[0][1]).toContain("Previous state: half_open");
    expect(sendToTrusteeMock.mock.calls[0][2]).toBe("normal");
  });

  it("does NOT dispatch a recovery alert when previous state was already closed", async () => {
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 0,
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: null,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightSuccess("RUPA_HEALTH_AGENT");

    // Give any deferred chain a chance to run, then assert it didn't.
    await new Promise((r) => setTimeout(r, 50));
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it("does NOT re-send a recovery alert on subsequent successes after recovery", async () => {
    // First success: was open, transitions to closed → 1 alert.
    const pausedAt = new Date(Date.now() - 2 * 60 * 1000);
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 3,
        state: "open",
        pausedAt,
        pausedUntil: new Date(Date.now() + 30 * 60 * 1000),
        lastFailureAt: pausedAt,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: pausedAt,
      },
    ];

    await recordPlaywrightSuccess("RUPA_HEALTH_AGENT");
    await waitForCalls(sendToTrusteeMock, 1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);

    // Subsequent success: row is now closed. No additional alert.
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 0,
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: pausedAt,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightSuccess("RUPA_HEALTH_AGENT");
    await new Promise((r) => setTimeout(r, 50));
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Task #218 — recovery threshold + half_open re-open behavior.
// ---------------------------------------------------------------------------
describe("recordPlaywrightSuccess healthy-window threshold", () => {
  it("first half_open probe success stays half_open and does NOT alert (default threshold=2)", async () => {
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 3,
        state: "half_open",
        halfOpenSuccesses: 0,
        pausedAt: new Date(Date.now() - 5 * 60 * 1000),
        pausedUntil: new Date(Date.now() - 1000),
        lastFailureAt: new Date(Date.now() - 5 * 60 * 1000),
        lastTripReason: "upstream 502",
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightSuccess("PRESENTATION_PDF");
    await new Promise((r) => setTimeout(r, 50));

    expect(sendToTrusteeMock).not.toHaveBeenCalled();
    const upsert = mocks.state.upsertCalls.at(-1);
    expect(upsert?.set?.state).toBe("half_open");
    expect(upsert?.set?.halfOpenSuccesses).toBe(1);
  });
});

describe("recordPlaywrightFailure half_open behavior", () => {
  let recordPlaywrightFailure: typeof import("../artifacts/api-server/src/services/playwright-circuit-breaker").recordPlaywrightFailure;

  beforeEach(async () => {
    ({ recordPlaywrightFailure } = await import(
      "../artifacts/api-server/src/services/playwright-circuit-breaker"
    ));
  });

  it("a single failure during half_open immediately re-opens with fresh cooldown and resets the probe counter", async () => {
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 3,
        state: "half_open",
        halfOpenSuccesses: 1,
        pausedAt: new Date(Date.now() - 65 * 60 * 1000),
        pausedUntil: new Date(Date.now() - 60 * 1000),
        lastFailureAt: new Date(Date.now() - 65 * 60 * 1000),
        lastTripReason: "previous trip",
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    const before = Date.now();
    const result = await recordPlaywrightFailure("PRESENTATION_PDF", "probe blew up");
    expect(result.open).toBe(true);
    expect(result.machineState).toBe("open");
    expect(result.halfOpenSuccesses).toBe(0);
    expect(result.lastTripReason).toBe("probe blew up");
    expect(result.pausedUntil).toBeInstanceOf(Date);
    // Fresh cooldown — pausedUntil should be ~60 minutes in the future.
    expect((result.pausedUntil as Date).getTime()).toBeGreaterThan(before + 50 * 60 * 1000);

    const upsert = mocks.state.upsertCalls.at(-1);
    expect(upsert?.set?.state).toBe("open");
    expect(upsert?.set?.halfOpenSuccesses).toBe(0);
    expect(upsert?.set?.lastTripReason).toBe("probe blew up");
  });
});

// ---------------------------------------------------------------------------
// formatDowntime is not exported; exercise it indirectly via the alert message.
// ---------------------------------------------------------------------------
describe("formatDowntime via recovery alert text", () => {
  async function downtimeLabelFor(pausedAt: Date | null): Promise<string> {
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 3,
        state: "open",
        pausedAt,
        pausedUntil: new Date(Date.now() + 60 * 60 * 1000),
        lastFailureAt: pausedAt,
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightSuccess("RUPA_HEALTH_AGENT");
    await waitForCalls(sendToTrusteeMock, 1);
    const msg = sendToTrusteeMock.mock.calls[0][1] as string;
    const match = msg.match(/Downtime: ([^\n]+)/);
    if (!match) throw new Error(`Downtime label not found in alert message: ${msg}`);
    return match[1].trim();
  }

  it("formats sub-minute downtime as seconds only", async () => {
    const label = await downtimeLabelFor(new Date(Date.now() - 42 * 1000));
    expect(label).toMatch(/^\d{1,2}s$/);
    const seconds = Number(label.replace("s", ""));
    expect(seconds).toBeGreaterThanOrEqual(41);
    expect(seconds).toBeLessThanOrEqual(43);
  });

  it("formats minute-range downtime as 'Xm Ys' without hours", async () => {
    // 3 minutes 7 seconds ago.
    const label = await downtimeLabelFor(new Date(Date.now() - (3 * 60 + 7) * 1000));
    expect(label).not.toContain("h");
    expect(label).toMatch(/^3m \d{1,2}s$/);
  });

  it("formats hour-range downtime as 'Xh Ym' (seconds suppressed once hours are present)", async () => {
    // 2 hours 15 minutes 33 seconds ago.
    const ms = (2 * 3600 + 15 * 60 + 33) * 1000;
    const label = await downtimeLabelFor(new Date(Date.now() - ms));
    expect(label).toMatch(/^2h 15m$/);
    expect(label).not.toMatch(/\ds/);
  });

  it("returns 'unknown' when pausedAt is missing", async () => {
    const label = await downtimeLabelFor(null);
    expect(label).toBe("unknown");
  });
});
