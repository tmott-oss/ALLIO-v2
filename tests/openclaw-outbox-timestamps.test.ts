import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { type Express } from "express";

const captured: { setArg: any } = { setArg: null };
const updatedRow = { id: "msg-1", status: "delivered" };

vi.mock("../artifacts/api-server/src/db", () => {
  const chain = {
    set(arg: any) {
      captured.setArg = arg;
      return chain;
    },
    where() {
      return chain;
    },
    async returning() {
      return [updatedRow];
    },
  };
  return {
    db: {
      update: () => chain,
      select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [] }) }) }) }),
      insert: () => ({ values: () => ({ returning: async () => [] }) }),
    },
  };
});

vi.mock("../artifacts/api-server/src/working-auth", () => ({
  requireAuth: (_req: any, _res: any, next: any) => next(),
  requireRole: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../artifacts/api-server/src/services/openclaw", () => ({
  flushPendingMessages: vi.fn(),
  forwardTaskToWebhook: vi.fn(),
}));

import { registerOpenClawRoutes } from "../artifacts/api-server/src/openclaw-routes";

const API_KEY = "test-openclaw-key";

function buildApp(): Express {
  const app = express();
  app.use(express.json());
  registerOpenClawRoutes(app);
  return app;
}

async function makeRequest(
  app: Express,
  method: "patch",
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const http = await import("http");
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => {
      const port = (server.address() as any).port;
      const reqBody = JSON.stringify(body);
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method: method.toUpperCase(),
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(reqBody).toString(),
            ...headers,
          },
        },
        (res) => {
          let data = "";
          res.on("data", (c) => (data += c));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode!, body: JSON.parse(data) });
            } catch {
              resolve({ status: res.statusCode!, body: data });
            }
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        resolve({ status: 500, body: { error: err.message } });
      });
      req.write(reqBody);
      req.end();
    });
  });
}

describe("PATCH /api/openclaw/outbox/:id — provider timestamps", () => {
  beforeEach(() => {
    captured.setArg = null;
    process.env.OPENCLAW_API_KEY = API_KEY;
  });

  it("stores the exact sentAt and deliveredAt instants the caller provides (no now() stamping)", async () => {
    const app = buildApp();
    const sentAtIso = "2026-04-01T12:34:56.000Z";
    const deliveredAtIso = "2026-04-01T12:34:57.250Z";

    const before = Date.now();
    const res = await makeRequest(
      app,
      "patch",
      "/api/openclaw/outbox/msg-1",
      { status: "delivered", sentAt: sentAtIso, deliveredAt: deliveredAtIso },
      { Authorization: `Bearer ${API_KEY}` },
    );
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(captured.setArg).toBeTruthy();
    expect(captured.setArg.status).toBe("delivered");
    expect(captured.setArg.sentAt).toBeInstanceOf(Date);
    expect(captured.setArg.deliveredAt).toBeInstanceOf(Date);
    expect((captured.setArg.sentAt as Date).toISOString()).toBe(sentAtIso);
    expect((captured.setArg.deliveredAt as Date).toISOString()).toBe(deliveredAtIso);

    // Sanity: the stored times must NOT be "now()" — they pre-date the request.
    const storedSent = (captured.setArg.sentAt as Date).getTime();
    const storedDelivered = (captured.setArg.deliveredAt as Date).getTime();
    expect(storedSent).toBeLessThan(before);
    expect(storedDelivered).toBeLessThan(before);
    expect(storedSent).not.toBe(after);
    expect(storedDelivered).not.toBe(after);
  });

  it("also stores the supplied sentAt when status is 'sent'", async () => {
    const app = buildApp();
    const sentAtIso = "2026-04-02T08:00:00.000Z";

    const res = await makeRequest(
      app,
      "patch",
      "/api/openclaw/outbox/msg-2",
      { status: "sent", sentAt: sentAtIso },
      { Authorization: `Bearer ${API_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(captured.setArg.status).toBe("sent");
    expect((captured.setArg.sentAt as Date).toISOString()).toBe(sentAtIso);
    expect(captured.setArg.deliveredAt).toBeUndefined();
  });

  it("falls back to new Date() for delivered when no deliveredAt is supplied", async () => {
    const app = buildApp();
    const before = Date.now();

    const res = await makeRequest(
      app,
      "patch",
      "/api/openclaw/outbox/msg-3",
      { status: "delivered" },
      { Authorization: `Bearer ${API_KEY}` },
    );
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(captured.setArg.status).toBe("delivered");
    expect(captured.setArg.deliveredAt).toBeInstanceOf(Date);
    const t = (captured.setArg.deliveredAt as Date).getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(after);
    // sentAt should NOT be set when caller didn't supply it on a 'delivered' patch
    expect(captured.setArg.sentAt).toBeUndefined();
  });

  it("falls back to new Date() for sent when no sentAt is supplied", async () => {
    const app = buildApp();
    const before = Date.now();

    const res = await makeRequest(
      app,
      "patch",
      "/api/openclaw/outbox/msg-4",
      { status: "sent" },
      { Authorization: `Bearer ${API_KEY}` },
    );
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(captured.setArg.status).toBe("sent");
    expect(captured.setArg.sentAt).toBeInstanceOf(Date);
    const t = (captured.setArg.sentAt as Date).getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(after);
  });

  it("ignores malformed timestamp strings and falls back to new Date()", async () => {
    const app = buildApp();
    const before = Date.now();

    const res = await makeRequest(
      app,
      "patch",
      "/api/openclaw/outbox/msg-5",
      { status: "delivered", sentAt: "not-a-date", deliveredAt: "" },
      { Authorization: `Bearer ${API_KEY}` },
    );
    const after = Date.now();

    expect(res.status).toBe(200);
    const dt = (captured.setArg.deliveredAt as Date).getTime();
    expect(dt).toBeGreaterThanOrEqual(before);
    expect(dt).toBeLessThanOrEqual(after);
    // Bad sentAt was ignored — must not appear in the update payload.
    expect(captured.setArg.sentAt).toBeUndefined();
  });
});
