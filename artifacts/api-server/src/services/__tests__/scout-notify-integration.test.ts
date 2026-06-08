import { describe, it, expect, afterEach } from 'vitest';
import { db } from '../../db';
import { sentinelNotifications } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { sentinel } from '../sentinel';

describe('scout digest sentinel notification (integration)', () => {
  const created: string[] = [];

  afterEach(async () => {
    for (const id of created.splice(0)) {
      await db.delete(sentinelNotifications).where(eq(sentinelNotifications.id, id));
    }
  });

  it('persists an industry_intel notification (enum accepts the type)', async () => {
    const prev = process.env.SENTINEL_ALERTS_DISABLED;
    delete process.env.SENTINEL_ALERTS_DISABLED;
    try {
      const row = await sentinel.notify({
        type: 'industry_intel',
        title: 'SCOUT test digest',
        message: 'integration test — industry_intel persistence',
        agentId: 'SCOUT',
        division: 'executive',
        priority: 2,
      });
      expect(row.id).toBeTruthy();
      created.push(row.id);

      const [fetched] = await db
        .select()
        .from(sentinelNotifications)
        .where(eq(sentinelNotifications.id, row.id));
      expect(fetched).toBeDefined();
      expect(fetched.type).toBe('industry_intel');
    } finally {
      if (prev !== undefined) process.env.SENTINEL_ALERTS_DISABLED = prev;
    }
  });

  it('also accepts the daily_digest notification type', async () => {
    const prev = process.env.SENTINEL_ALERTS_DISABLED;
    delete process.env.SENTINEL_ALERTS_DISABLED;
    try {
      const row = await sentinel.notify({
        type: 'daily_digest',
        title: 'SCOUT test daily digest',
        message: 'integration test — daily_digest persistence',
        agentId: 'SCOUT',
        division: 'executive',
        priority: 2,
      });
      expect(row.id).toBeTruthy();
      created.push(row.id);
      expect(row.type).toBe('daily_digest');
    } finally {
      if (prev !== undefined) process.env.SENTINEL_ALERTS_DISABLED = prev;
    }
  });
});
