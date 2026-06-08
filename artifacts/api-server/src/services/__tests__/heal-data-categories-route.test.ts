import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { db } from '../../db';
import { sentinelNotifications } from '@shared/schema';
import { sql } from 'drizzle-orm';

// Exercise the FULL on-demand heal route end-to-end:
//   POST /api/sentinel/data-categories/heal
// It detects missing enum *types*, runs the SAME guarded additive-only provision
// the boot path uses, and persists the distinct "auto-provisioned" sentinel alert
// (notifyProvisionedDataCategories) while reporting non-additive gaps as
// stillMissing (notifyMissingDataCategories).
//
// Only `detectMissingEnumTypes` is mocked — it can only ever report enum types
// declared in @shared/schema, so it cannot surface a throwaway type on a healthy
// DB. Everything else is REAL: the route handler, the additive-only guard +
// CREATE TYPE in `autoProvisionMissingEnumTypes`, and the real sentinel
// notifications persisted to the live test DB.
vi.mock('../../ensure-enums', async (importActual) => {
  const actual = await importActual<typeof import('../../ensure-enums')>();
  // Default to "nothing missing" so any incidental call (e.g. the import-time
  // startup detection) stays a clean no-op; each test queues its own scenario
  // via mockResolvedValueOnce.
  return { ...actual, detectMissingEnumTypes: vi.fn(async () => []) };
});

import { detectMissingEnumTypes, type MissingEnumType } from '../../ensure-enums';
import { registerSentinelRoutes } from '../../sentinel-routes';

const detectMock = vi.mocked(detectMissingEnumTypes);

function makeApp() {
  const app = express();
  app.use(express.json());
  registerSentinelRoutes(app);
  return app;
}

describe('POST /api/sentinel/data-categories/heal (full route)', () => {
  // Unique per run so the 6h alert dedupe never suppresses the persisted alerts.
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const provisionName = `test_heal_provision_${suffix}`;
  const blockedName = `test_heal_blocked_${suffix}`;

  const provisionType: MissingEnumType = {
    name: provisionName,
    values: ['alpha', 'beta'],
    createTypeSql: `CREATE TYPE "${provisionName}" AS ENUM ('alpha', 'beta');`,
  };
  // Not a purely-additive CREATE TYPE → the additive-only guard rejects it, so it
  // is reported back as stillMissing and never run.
  const blockedType: MissingEnumType = {
    name: blockedName,
    values: ['x'],
    createTypeSql: `ALTER TYPE "${blockedName}" ADD VALUE 'x';`,
  };

  const prevAlertsDisabled = process.env.SENTINEL_ALERTS_DISABLED;

  beforeEach(() => {
    // notify() short-circuits without inserting when alerts are disabled.
    delete process.env.SENTINEL_ALERTS_DISABLED;
  });

  afterEach(async () => {
    detectMock.mockClear();
    if (prevAlertsDisabled !== undefined) {
      process.env.SENTINEL_ALERTS_DISABLED = prevAlertsDisabled;
    }
    // Drop any throwaway type we created and purge the alerts we persisted so the
    // test is repeatable within the 6h dedupe window.
    await db.execute(sql.raw(`DROP TYPE IF EXISTS "${provisionName}"`));
    await db.execute(sql.raw(`DROP TYPE IF EXISTS "${blockedName}"`));
    await db
      .delete(sentinelNotifications)
      .where(sql`${sentinelNotifications.message} LIKE ${'%' + suffix + '%'}`);
  });

  it('provisions a missing category, logs the auto-provisioned alert, and reports non-additive ones as stillMissing', async () => {
    detectMock.mockResolvedValueOnce([provisionType, blockedType]);

    const res = await request(makeApp())
      .post('/api/sentinel/data-categories/heal')
      .expect(200);

    // The route reports the additive type under provisioned[] and the
    // non-additive one under stillMissing[].
    expect(res.body.success).toBe(true);
    expect(res.body.missingBefore).toBe(2);
    expect(res.body.provisioned).toHaveLength(1);
    expect(res.body.provisioned[0].name).toBe(provisionName);
    expect(res.body.stillMissing).toHaveLength(1);
    expect(res.body.stillMissing[0].name).toBe(blockedName);

    // The additive type was genuinely created in the live DB; the blocked one was not.
    const types: any = await db.execute(
      sql`SELECT typname FROM pg_type WHERE typname IN (${provisionName}, ${blockedName})`,
    );
    const liveNames = (types.rows as { typname: string }[]).map((r) => r.typname);
    expect(liveNames).toContain(provisionName);
    expect(liveNames).not.toContain(blockedName);

    // notifyProvisionedDataCategories persisted the DISTINCT auto-provisioned alert.
    const provisionedAlerts: any = await db.execute(sql`
      SELECT title, message, type, priority FROM sentinel_notifications
      WHERE type = 'system_alert'
        AND title LIKE 'Database auto-provisioned%'
        AND message LIKE ${'%' + provisionName + '%'}
    `);
    expect(provisionedAlerts.rows).toHaveLength(1);
    expect(provisionedAlerts.rows[0].message).toContain(provisionType.createTypeSql);

    // notifyMissingDataCategories fired for the category left needing a migration.
    const missingAlerts: any = await db.execute(sql`
      SELECT title, message FROM sentinel_notifications
      WHERE type = 'system_alert'
        AND title LIKE 'Database missing%'
        AND message LIKE ${'%' + blockedName + '%'}
    `);
    expect(missingAlerts.rows).toHaveLength(1);

    // The provisioned name must NOT also appear in a "still missing" alert.
    const crossover: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE title LIKE 'Database missing%'
        AND message LIKE ${'%' + provisionName + '%'}
    `);
    expect(crossover.rows).toHaveLength(0);
  });

  it('is a no-op that persists no alert when nothing is missing', async () => {
    detectMock.mockResolvedValueOnce([]);

    const res = await request(makeApp())
      .post('/api/sentinel/data-categories/heal')
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.missingBefore).toBe(0);
    expect(res.body.provisioned).toEqual([]);
    expect(res.body.stillMissing).toEqual([]);

    const anyAlerts: any = await db.execute(sql`
      SELECT id FROM sentinel_notifications
      WHERE message LIKE ${'%' + suffix + '%'}
    `);
    expect(anyAlerts.rows).toHaveLength(0);
  });
});
