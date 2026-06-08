import { describe, it, expect, vi, beforeEach } from "vitest";

// ---------------------------------------------------------------------------
// Mock collaborators BEFORE importing the modules under test. vi.mock calls
// are hoisted by Vitest, so the factories below run before any subsequent
// `import` resolves.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  state: {
    selectRows: [] as any[],
    upsertCalls: [] as Array<{ values: any; set: any }>,
  },
}));

const sendToTrusteeMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("../artifacts/api-server/src/services/openclaw", () => ({
  sendToTrustee: sendToTrusteeMock,
}));

// log() is imported by playwright-health-alerts. Mocking the index module
// avoids pulling in the express bootstrap at test time.
vi.mock("../artifacts/api-server/src/index", () => ({
  log: vi.fn(),
}));

// NOTE: We deliberately do NOT mock playwright-health-alerts here. The
// circuit-breaker dispatches via a deferred dynamic import of that module
// (to break a circular dep), and the goal of this test file is to prove the
// real Trustee/SENTINEL dispatch path is exercised end-to-end on
// closed→open transitions when no snooze is active.

vi.mock("../artifacts/api-server/src/db", () => {
  // Build a chainable insert thenable that supports BOTH usage patterns in
  // the production code:
  //   await db.insert(t).values({...}).onConflictDoUpdate({...})  // upsert
  //   await db.insert(t).values({...}).catch(err => ...)          // plain insert
  const makeInsertChain = (values: any) => {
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
    insert: vi.fn(() => ({
      values: vi.fn((values: any) => makeInsertChain(values)),
    })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({
        where: vi.fn(async () => undefined),
      })),
    })),
    transaction: vi.fn(async (cb: (tx: any) => Promise<any>) => cb(dbMock)),
  };
  return { db: dbMock };
});

// Heavy admin-routes deps – stubbed so importing registerAdminRoutes is cheap
// and free of network/env side-effects.
vi.mock("../artifacts/api-server/src/services/woocommerce", () => ({
  wooCommerceService: { getProducts: vi.fn(async () => ({ total: 0 })) },
}));
vi.mock("../artifacts/api-server/src/services/signnow", () => ({
  signNowService: {},
}));
vi.mock("../artifacts/api-server/src/services/asset-catalog", () => ({
  indexAllMarketingAssets: vi.fn(),
  searchAssets: vi.fn(),
  checkExistingAsset: vi.fn(),
  getAssetStats: vi.fn(),
}));
vi.mock("../artifacts/api-server/src/services/integration-registry", () => ({
  getAllIntegrationStatuses: vi.fn(),
  testIntegration: vi.fn(),
}));
vi.mock("../artifacts/api-server/src/services/mcp-client-manager", () => ({
  mcpClientManager: { listConnections: vi.fn(() => []) },
}));
vi.mock("../artifacts/api-server/src/services/mcp-server-registry", () => ({
  getMcpServerRegistry: vi.fn(() => ({})),
}));
vi.mock("../artifacts/api-server/src/storage", () => ({
  storage: {
    getAllMembers: vi.fn(async () => []),
    getAllClinics: vi.fn(async () => []),
    getPrograms: vi.fn(async () => []),
  },
}));
vi.mock("../artifacts/api-server/src/lib/preview-mode", () => ({
  validatePreviewMode: vi.fn(() => true),
}));

// All seed helpers are admin-only side-bands; safe to stub.
vi.mock("../artifacts/api-server/src/seeds/ecs-training-seed", () => ({ seedECSTraining: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/gerson-therapy-seed", () => ({ seedGersonTherapy: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/pma-law-training-seed", () => ({ seedPMALawTraining: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/peptide-training-seed", () => ({ seedPeptideTraining: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/diane-candida-cookbook-seed", () => ({ seedDianeCandidaCookbook: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/ozone-training-seed", () => ({ seedOzoneTraining: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/connect-source-materials-seed", () => ({
  connectSourceMaterials: () => ({}),
  autoConnectByKeywordMatch: () => ({}),
}));
vi.mock("../artifacts/api-server/src/seeds/batch-interactive-content-seed", () => ({
  generateInteractiveContent: () => ({}),
  generateSingleModuleContent: () => ({}),
}));
vi.mock("../artifacts/api-server/src/seeds/diet-cancer-training-seed", () => ({
  seedDietCancerTraining: () => ({}),
  dietCancerContent: {},
}));
vi.mock("../artifacts/api-server/src/seeds/ivermectin-training-seed", () => ({ seedIvermectinTraining: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/complete-remaining-modules-seed", () => ({ seedRemainingModules: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/enhance-modules-with-media", () => ({
  enhanceModulesWithMedia: () => ({}),
  getAvailableMediaAssets: () => ({}),
}));
vi.mock("../artifacts/api-server/src/seeds/achievements-seed", () => ({ seedAchievements: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/lba-blood-samples-seed", () => ({ seedLBABloodSamples: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/lba-certification-seed", () => ({ seedLBACertification: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/lba-certification-exam-seed", () => ({ seedLBACertificationExam: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/nulife-blood-samples-seed", () => ({ seedNuLifeBloodSamples: () => ({}) }));
vi.mock("../artifacts/api-server/src/seeds/nulife-lba-training-seed", () => ({ seedNuLifeTraining: () => ({}) }));

// requireRole returns a permissive middleware so we can drive route handlers
// directly in tests without exercising the auth layer.
vi.mock("../artifacts/api-server/src/working-auth", () => ({
  requireRole: () => (_req: any, _res: any, next: any) => next(),
  requireAuth: (_req: any, _res: any, next: any) => next(),
}));

import { recordPlaywrightFailure } from "../artifacts/api-server/src/services/playwright-circuit-breaker";
import { registerAdminRoutes } from "../artifacts/api-server/src/routes/admin-routes";

beforeEach(() => {
  mocks.state.selectRows = [];
  mocks.state.upsertCalls.length = 0;
  sendToTrusteeMock.mockClear();
});

// The circuit-breaker dispatches alerts via a fire-and-forget dynamic import
// (`import('./playwright-health-alerts').then(...)`). Awaiting `import()`
// involves a microtask + an extra .then chain; one setImmediate is not always
// enough. Poll until the mock observes the expected call count.
async function waitForCalls(mock: { mock: { calls: any[] } }, count: number, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (mock.mock.calls.length >= count) return;
    await new Promise((r) => setTimeout(r, 5));
  }
}

// ---------------------------------------------------------------------------
// (a) Trustee/email alerts are SUPPRESSED while a snooze is active
// (b) Snoozes auto-expire and the next failure pages again
// (c) Clearing the snooze immediately re-enables alerts
// ---------------------------------------------------------------------------
describe("recordPlaywrightFailure snooze behavior", () => {
  it("suppresses Trustee alert on closed→open transition while snoozed", async () => {
    const future = new Date(Date.now() + 30 * 60 * 1000);
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 2, // next failure trips threshold of 3
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: null,
        snoozedUntil: future,
        snoozedAt: new Date(),
        snoozedBy: "operator@example.com",
        snoozeReason: "Vendor maintenance window",
        updatedAt: new Date(),
      },
    ];

    const state = await recordPlaywrightFailure("RUPA_HEALTH_AGENT", "boom");

    expect(state.open).toBe(true);
    expect(state.consecutiveFailures).toBe(3);
    // Give any fire-and-forget alert chain a chance to run, then assert it didn't.
    await new Promise((r) => setTimeout(r, 50));
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it("dispatches Trustee alert on closed→open transition once snooze has expired", async () => {
    const past = new Date(Date.now() - 60 * 1000);
    mocks.state.selectRows = [
      {
        agentId: "RUPA_HEALTH_AGENT",
        consecutiveFailures: 2,
        state: "closed",
        pausedAt: null,
        pausedUntil: null,
        lastFailureAt: null,
        snoozedUntil: past, // expired
        snoozedAt: new Date(past.getTime() - 60_000),
        snoozedBy: "operator@example.com",
        snoozeReason: "old snooze",
        updatedAt: new Date(),
      },
    ];

    const state = await recordPlaywrightFailure("RUPA_HEALTH_AGENT", "boom");

    expect(state.open).toBe(true);
    // Wait for the deferred dynamic import + Promise.all chain inside
    // alertCircuitBreakerOpened to actually invoke sendToTrustee.
    await waitForCalls(sendToTrusteeMock, 1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    const [agentTag, msg, severity] = sendToTrusteeMock.mock.calls[0];
    expect(agentTag).toBe("PLAYWRIGHT-CIRCUIT-BREAKER");
    expect(msg).toContain("OFFLINE: RUPA_HEALTH_AGENT");
    expect(msg).toContain("Failure count: 3");
    expect(severity).toBe("high");
  });

  it("does not dispatch when below the failure threshold (no transition)", async () => {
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

    const state = await recordPlaywrightFailure("RUPA_HEALTH_AGENT", "boom");

    expect(state.open).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });

  it("re-enables Trustee alerts immediately after snooze is cleared", async () => {
    // Simulates state right after DELETE /snooze: snoozedUntil is null but
    // prior failure count remains. The next failure trips the breaker and
    // SHOULD page on-call.
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 2,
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

    const state = await recordPlaywrightFailure("PRESENTATION_PDF", "boom");

    expect(state.open).toBe(true);
    await waitForCalls(sendToTrusteeMock, 1);
    expect(sendToTrusteeMock).toHaveBeenCalledTimes(1);
    expect(sendToTrusteeMock.mock.calls[0][1]).toContain("OFFLINE: PRESENTATION_PDF");
    expect(sendToTrusteeMock.mock.calls[0][2]).toBe("high");
  });

  it("does not dispatch a duplicate alert when circuit is already open", async () => {
    // Already open: subsequent failures should not page again until recovery.
    mocks.state.selectRows = [
      {
        agentId: "PRESENTATION_PDF",
        consecutiveFailures: 5,
        state: "open",
        pausedAt: new Date(Date.now() - 10 * 60 * 1000),
        pausedUntil: new Date(Date.now() + 50 * 60 * 1000),
        lastFailureAt: new Date(),
        snoozedUntil: null,
        snoozedAt: null,
        snoozedBy: null,
        snoozeReason: null,
        updatedAt: new Date(),
      },
    ];

    await recordPlaywrightFailure("PRESENTATION_PDF", "still failing");
    await new Promise((r) => setTimeout(r, 50));
    expect(sendToTrusteeMock).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// POST/DELETE /api/admin/automation-health/agents/:agentId/snooze
// ---------------------------------------------------------------------------

interface CapturedHandler {
  method: string;
  path: string;
  handler: (req: any, res: any, next?: any) => any;
}

function captureRoutes(): Map<string, CapturedHandler> {
  const handlers = new Map<string, CapturedHandler>();
  const make = (method: string) => (path: string, ...rest: any[]) => {
    const handler = rest[rest.length - 1];
    handlers.set(`${method} ${path}`, { method, path, handler });
  };
  const fakeApp: any = {
    get: make("GET"),
    post: make("POST"),
    put: make("PUT"),
    patch: make("PATCH"),
    delete: make("DELETE"),
    use: vi.fn(),
    options: make("OPTIONS"),
    head: make("HEAD"),
  };
  registerAdminRoutes(fakeApp);
  return handlers;
}

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: null as any,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: any) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

describe("POST /api/admin/automation-health/agents/:agentId/snooze", () => {
  const routes = captureRoutes();
  const route = routes.get("POST /api/admin/automation-health/agents/:agentId/snooze");

  it("registers the snooze route", () => {
    expect(route).toBeDefined();
  });

  it("returns 404 for an unknown automation agent id", async () => {
    const req = {
      params: { agentId: "NOT_A_REAL_AGENT" },
      body: { minutes: 30 },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    await route!.handler(req, res);
    expect(res.statusCode).toBe(404);
    expect(res.body.error).toMatch(/Unknown automation agent/);
  });

  it("returns 400 when minutes is missing or non-numeric", async () => {
    const req = {
      params: { agentId: "RUPA_HEALTH_AGENT" },
      body: { reason: "no minutes" },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    await route!.handler(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/minutes is required/);
  });

  it("rejects snoozes longer than 24 hours", async () => {
    const req = {
      params: { agentId: "RUPA_HEALTH_AGENT" },
      body: { minutes: 24 * 60 + 1 },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    await route!.handler(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/24h/);
  });

  it("accepts a valid snooze, stamps the actor, and persists snooze fields", async () => {
    const req = {
      params: { agentId: "RUPA_HEALTH_AGENT" },
      body: { minutes: 60, reason: "vendor outage" },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    const before = Date.now();
    await route!.handler(req, res);
    const after = Date.now();

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.agentId).toBe("RUPA_HEALTH_AGENT");
    expect(res.body.alertSnoozedBy).toBe("ops@example.com");
    expect(res.body.alertSnoozeReason).toBe("vendor outage");

    const until = new Date(res.body.alertSnoozedUntil).getTime();
    expect(until).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
    expect(until).toBeLessThanOrEqual(after + 60 * 60 * 1000);

    // The upsert payload should carry every snooze field for the conflict
    // path, including actor stamping and the bounded reason text.
    const upsert = mocks.state.upsertCalls.at(-1)!;
    expect(upsert.values.agentId).toBe("RUPA_HEALTH_AGENT");
    expect(upsert.values.snoozedBy).toBe("ops@example.com");
    expect(upsert.values.snoozeReason).toBe("vendor outage");
    expect(upsert.values.snoozedUntil).toBeInstanceOf(Date);
    expect(upsert.set.snoozedBy).toBe("ops@example.com");
    expect(upsert.set.snoozeReason).toBe("vendor outage");
    expect(upsert.set.snoozedUntil).toBeInstanceOf(Date);
  });

  it("falls back to id/username/'admin' when no email is present", async () => {
    const req = {
      params: { agentId: "RUPA_HEALTH_AGENT" },
      body: { minutes: 5 },
      user: { id: "user-42" },
    };
    const res = makeRes();
    await route!.handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.alertSnoozedBy).toBe("user-42");
  });

  it("clears snooze fields when minutes <= 0", async () => {
    const req = {
      params: { agentId: "RUPA_HEALTH_AGENT" },
      body: { minutes: 0 },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    await route!.handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.alertSnoozedUntil).toBeNull();

    const upsert = mocks.state.upsertCalls.at(-1)!;
    expect(upsert.set.snoozedUntil).toBeNull();
    expect(upsert.set.snoozedAt).toBeNull();
    expect(upsert.set.snoozedBy).toBeNull();
    expect(upsert.set.snoozeReason).toBeNull();
  });
});

describe("DELETE /api/admin/automation-health/agents/:agentId/snooze", () => {
  const routes = captureRoutes();
  const route = routes.get("DELETE /api/admin/automation-health/agents/:agentId/snooze");

  it("registers the snooze-clear route", () => {
    expect(route).toBeDefined();
  });

  it("returns 404 for an unknown automation agent id", async () => {
    const req = { params: { agentId: "NOPE" }, user: { email: "ops@example.com" } };
    const res = makeRes();
    await route!.handler(req, res);
    expect(res.statusCode).toBe(404);
  });

  it("nulls out every snooze field for a known agent", async () => {
    const req = {
      params: { agentId: "PRESENTATION_PDF" },
      user: { email: "ops@example.com" },
    };
    const res = makeRes();
    await route!.handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.alertSnoozedUntil).toBeNull();

    const upsert = mocks.state.upsertCalls.at(-1)!;
    expect(upsert.set.snoozedUntil).toBeNull();
    expect(upsert.set.snoozedAt).toBeNull();
    expect(upsert.set.snoozedBy).toBeNull();
    expect(upsert.set.snoozeReason).toBeNull();
  });
});
