import { describe, it, expect, vi, beforeEach } from "vitest";

// In-memory mock store keyed by alertKey
type Row = {
  alert_key: string;
  alert_type: string;
  entity: string;
  severity: string;
  bucket: string | null;
  last_fingerprint: string | null;
  last_sent_at: Date;
  cooldown_seconds: number;
  fired_count: number;
  suppressed_count: number;
  resolved_at: Date | null;
};

const store = new Map<string, Row>();

function parseValue(v: any): any {
  if (v && typeof v === "object" && "value" in v) return v.value;
  return v;
}

function execSql(query: string, params: any[]): { rows: any[]; rowCount: number } {
  const q = query.replace(/\s+/g, " ").trim();
  const p = params.map(parseValue);

  if (q.startsWith("SELECT alert_key")) {
    const key = p[0];
    const row = store.get(key);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }

  if (q.startsWith("INSERT INTO sentinel_alert_dedupe")) {
    const [alertKey, alertType, entity, severity, bucket, fingerprint, cooldown] = p;
    const existing = store.get(alertKey);
    if (existing) {
      existing.last_fingerprint = fingerprint ?? null;
      existing.last_sent_at = new Date();
      existing.cooldown_seconds = Number(cooldown);
      existing.fired_count += 1;
      existing.resolved_at = null;
    } else {
      store.set(alertKey, {
        alert_key: alertKey,
        alert_type: alertType,
        entity,
        severity,
        bucket: bucket ?? null,
        last_fingerprint: fingerprint ?? null,
        last_sent_at: new Date(),
        cooldown_seconds: Number(cooldown),
        fired_count: 1,
        suppressed_count: 0,
        resolved_at: null,
      });
    }
    return { rows: [], rowCount: 1 };
  }

  if (q.startsWith("UPDATE sentinel_alert_dedupe SET suppressed_count")) {
    const key = p[0];
    const row = store.get(key);
    if (row) row.suppressed_count += 1;
    return { rows: [], rowCount: row ? 1 : 0 };
  }

  if (q.startsWith("UPDATE sentinel_alert_dedupe SET resolved_at")) {
    const key = p[0];
    const row = store.get(key);
    if (row && !row.resolved_at) {
      row.resolved_at = new Date();
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }

  if (q.startsWith("DELETE FROM sentinel_alert_dedupe")) {
    const key = p[0];
    const had = store.delete(key);
    return { rows: [], rowCount: had ? 1 : 0 };
  }

  if (q.startsWith("SELECT * FROM sentinel_alert_dedupe")) {
    return { rows: Array.from(store.values()), rowCount: store.size };
  }

  return { rows: [], rowCount: 0 };
}

import { PgDialect } from "drizzle-orm/pg-core";
const dialect = new PgDialect();

// Serialize mock transactions globally so that concurrent shouldSendAlert()
// callers under Promise.all behave the way the real Postgres advisory lock
// makes them behave on the same key. (Stricter than per-key, but the
// concurrency assertion holds.)
let txChain: Promise<unknown> = Promise.resolve();

const txExecute = async (queryObj: any) => {
  const built = dialect.sqlToQuery(queryObj);
  // pg_advisory_xact_lock + a few NOW()-like helpers are no-ops in the mock.
  if (/pg_advisory_xact_lock/i.test(built.sql)) {
    return { rows: [], rowCount: 0 };
  }
  return execSql(built.sql, built.params as any[]);
};

vi.mock("../artifacts/api-server/src/db", () => ({
  db: {
    execute: vi.fn(async (queryObj: any) => {
      const built = dialect.sqlToQuery(queryObj);
      return execSql(built.sql, built.params as any[]);
    }),
    transaction: vi.fn(async (cb: (tx: { execute: typeof txExecute }) => Promise<any>) => {
      const next = txChain.then(() => cb({ execute: txExecute }));
      txChain = next.catch(() => undefined);
      return next;
    }),
  },
}));

vi.mock("../artifacts/api-server/src/index", () => ({
  log: () => {},
}));

import {
  shouldSendAlert,
  markAlertResolved,
  buildAlertKey,
  clearAlertDedupeByKey,
} from "../artifacts/api-server/src/services/sentinel-alert-dedupe";

describe("SENTINEL alert dedupe (Task #219)", () => {
  beforeEach(() => {
    store.clear();
  });

  it("first fire delivers, repeats within cooldown are suppressed (regression)", async () => {
    const opts = {
      alertType: "circuit_breaker",
      entity: "RUPA",
      severity: "high" as const,
      cooldownSeconds: 1800,
      fingerprintInput: "circuit_breaker|RUPA|paused",
    };

    const decisions = [];
    for (let i = 0; i < 5; i++) {
      decisions.push(await shouldSendAlert(opts));
    }

    const sent = decisions.filter((d) => d.send);
    const suppressed = decisions.filter((d) => !d.send);
    expect(sent.length).toBe(1);
    expect(sent[0].reason).toBe("first_fire");
    expect(suppressed.length).toBe(4);
    for (const d of suppressed) {
      expect(d.reason).toBe("suppressed_within_cooldown");
    }
  });

  it("fingerprint change inside cooldown allows a fresh send", async () => {
    const base = {
      alertType: "stuck_task",
      entity: "PIXEL",
      severity: "high" as const,
      cooldownSeconds: 3600,
    };

    const a = await shouldSendAlert({ ...base, fingerprintInput: "1 stuck task" });
    expect(a.send).toBe(true);

    const b = await shouldSendAlert({ ...base, fingerprintInput: "1 stuck task" });
    expect(b.send).toBe(false);

    const c = await shouldSendAlert({ ...base, fingerprintInput: "7 stuck tasks" });
    expect(c.send).toBe(true);
    expect(c.reason).toBe("fingerprint_changed");
  });

  it("markAlertResolved allows re-fire even within cooldown", async () => {
    const opts = {
      alertType: "circuit_breaker",
      entity: "DR-TRIAGE",
      severity: "high" as const,
      cooldownSeconds: 3600,
      fingerprintInput: "x",
    };

    const a = await shouldSendAlert(opts);
    expect(a.send).toBe(true);

    const b = await shouldSendAlert(opts);
    expect(b.send).toBe(false);

    const resolved = await markAlertResolved(opts);
    expect(resolved).toBe(true);

    const c = await shouldSendAlert(opts);
    expect(c.send).toBe(true);
    expect(c.reason).toBe("resolved_then_refired");
  });

  it("buildAlertKey is stable & lowercases consistently", () => {
    const k1 = buildAlertKey({ alertType: "Circuit_Breaker", entity: "RUPA", severity: "high" });
    const k2 = buildAlertKey({ alertType: "circuit_breaker", entity: "canva", severity: "HIGH" } as any);
    expect(k1).toBe(k2);
    expect(k1).toBe("circuit_breaker|canva|high");
  });

  it("clearAlertDedupeByKey removes the row entirely", async () => {
    const opts = {
      alertType: "backup_failed",
      entity: "global",
      severity: "urgent" as const,
      cooldownSeconds: 600,
    };
    await shouldSendAlert(opts);
    expect(store.size).toBe(1);
    const key = buildAlertKey(opts);
    const deleted = await clearAlertDedupeByKey(key);
    expect(deleted).toBe(true);
    expect(store.size).toBe(0);

    // Next fire is treated as first_fire again
    const next = await shouldSendAlert(opts);
    expect(next.send).toBe(true);
    expect(next.reason).toBe("first_fire");
  });

  it("is atomic under concurrent fires for the same key (regression)", async () => {
    const opts = {
      alertType: "circuit_breaker",
      entity: "RACE-AGENT",
      severity: "high" as const,
      cooldownSeconds: 1800,
      fingerprintInput: "concurrent",
    };

    // Fire 25 concurrent requests at once. With the per-key advisory lock
    // (simulated by the serialized transaction mock), exactly one must
    // resolve to send=true. Without atomicity, multiple would race past the
    // SELECT and all return send=true.
    const results = await Promise.all(
      Array.from({ length: 25 }, () => shouldSendAlert(opts)),
    );
    const sent = results.filter((r) => r.send);
    const suppressed = results.filter((r) => !r.send);

    expect(sent.length).toBe(1);
    expect(sent[0].reason).toBe("first_fire");
    expect(suppressed.length).toBe(24);
    for (const d of suppressed) {
      expect(d.reason).toBe("suppressed_within_cooldown");
    }

    const row = store.get(buildAlertKey(opts))!;
    expect(row.fired_count).toBe(1);
    expect(row.suppressed_count).toBe(24);
  });

  it("counts suppressed re-fires for observability", async () => {
    const opts = {
      alertType: "pw_backlog",
      entity: "global",
      severity: "high" as const,
      cooldownSeconds: 1800,
      fingerprintInput: "backlog=5",
    };
    await shouldSendAlert(opts);
    await shouldSendAlert(opts);
    await shouldSendAlert(opts);
    const row = store.get(buildAlertKey(opts))!;
    expect(row.fired_count).toBe(1);
    expect(row.suppressed_count).toBe(2);
  });
});
