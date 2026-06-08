import { describe, it, expect, vi, beforeEach } from "vitest";

// Mocks (hoisted before the module under test). Mirrors the pattern in
// tests/circuit-breaker-recovery.test.ts. Covers the Task #218 requirement
// that operators can see a distinct `snoozed` state in the breaker payload
// surfaced to /api/admin/agents/playwright-health.

const mocks = vi.hoisted(() => ({
  state: {
    selectRows: [] as any[],
    updateCalls: [] as Array<{ set: any }>,
  },
}));

vi.mock("../artifacts/api-server/src/services/openclaw", () => ({
  sendToTrustee: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../artifacts/api-server/src/index", () => ({ log: vi.fn() }));

vi.mock("../artifacts/api-server/src/db", () => {
  const dbMock = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => mocks.state.selectRows),
        })),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        onConflictDoUpdate: vi.fn(async () => undefined),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((set: any) => {
        mocks.state.updateCalls.push({ set });
        return { where: vi.fn(async () => undefined) };
      }),
    })),
  };
  return { db: dbMock };
});

import { checkPlaywrightCircuit } from "../artifacts/api-server/src/services/playwright-circuit-breaker";

beforeEach(() => {
  mocks.state.selectRows = [];
  mocks.state.updateCalls.length = 0;
});

describe("checkPlaywrightCircuit snoozed state reporting", () => {
  it("reports state='snoozed' as overlay when snoozedUntil > now (closed beneath)", async () => {
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 0,
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: null,
        halfOpenSuccesses: 0,
        lastTripReason: null,
        snoozedUntil: new Date(Date.now() + 30 * 60 * 1000),
        snoozedAt: new Date(Date.now() - 60 * 1000),
        snoozedBy: "trustee-42",
        snoozeReason: "PIXEL upstream maintenance",
        updatedAt: new Date(),
      },
    ];

    const r = await checkPlaywrightCircuit("PRESENTATION_PDF");
    expect(r.state).toBe("snoozed");
    expect(r.machineState).toBe("closed");
    expect(r.snoozedBy).toBe("trustee-42");
    expect(r.snoozeReason).toBe("PIXEL upstream maintenance");
    expect(r.snoozedUntil).toBeInstanceOf(Date);
    expect(r.open).toBe(false);
  });

  it("reports state='snoozed' overlay even while underlying breaker is open", async () => {
    const pausedUntil = new Date(Date.now() + 45 * 60 * 1000);
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 3,
        state: "open",
        pausedAt: new Date(Date.now() - 5 * 60 * 1000),
        pausedUntil,
        lastFailureAt: new Date(Date.now() - 5 * 60 * 1000),
        halfOpenSuccesses: 0,
        lastTripReason: "Canva login timeout",
        snoozedUntil: new Date(Date.now() + 30 * 60 * 1000),
        snoozedAt: new Date(),
        snoozedBy: "trustee-42",
        snoozeReason: "investigating",
        updatedAt: new Date(),
      },
    ];

    const r = await checkPlaywrightCircuit("PRESENTATION_PDF");
    expect(r.state).toBe("snoozed");
    expect(r.machineState).toBe("open");
    expect(r.open).toBe(true);
    expect(r.lastTripReason).toBe("Canva login timeout");
    expect(r.snoozedUntil).toBeInstanceOf(Date);
  });

  it("does NOT report snoozed once the snooze window has expired", async () => {
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 0,
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: null,
        halfOpenSuccesses: 0,
        lastTripReason: null,
        snoozedUntil: new Date(Date.now() - 60 * 1000),
        snoozedAt: new Date(Date.now() - 60 * 60 * 1000),
        snoozedBy: "trustee-42",
        snoozeReason: "stale",
        updatedAt: new Date(),
      },
    ];

    const r = await checkPlaywrightCircuit("PRESENTATION_PDF");
    expect(r.state).toBe("closed");
    expect(r.machineState).toBe("closed");
    expect(r.snoozedUntil).toBeNull();
    expect(r.snoozedBy).toBeNull();
    expect(r.snoozeReason).toBeNull();
  });

  it("auto-transitions open -> half_open once cooldown elapses and surfaces recoveryThreshold", async () => {
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 3,
        state: "open",
        pausedAt: new Date(Date.now() - 90 * 60 * 1000),
        pausedUntil: new Date(Date.now() - 60 * 1000),
        lastFailureAt: new Date(Date.now() - 90 * 60 * 1000),
        halfOpenSuccesses: 0,
        lastTripReason: "stale upstream",
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    const r = await checkPlaywrightCircuit("PRESENTATION_PDF");
    expect(r.state).toBe("half_open");
    expect(r.machineState).toBe("half_open");
    expect(r.open).toBe(false);
    expect(r.recoveryThreshold).toBeGreaterThanOrEqual(1);
    expect(mocks.state.updateCalls.length).toBe(1);
    expect(mocks.state.updateCalls[0].set.state).toBe("half_open");
  });
});
