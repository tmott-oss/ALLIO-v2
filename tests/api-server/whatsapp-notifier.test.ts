import { describe, it, expect, vi, beforeEach } from 'vitest';

const inserted: any[] = [];
const updated: any[] = [];

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    insert: () => ({
      values: (v: any) => ({
        returning: async () => {
          const row = { id: `wa_${inserted.length + 1}`, ...v };
          inserted.push(row);
          return [row];
        },
      }),
    }),
    update: () => ({
      set: (v: any) => ({
        where: async () => {
          updated.push(v);
          return undefined;
        },
      }),
    }),
    select: () => ({
      from: () => ({
        limit: async () => inserted.slice().reverse(),
      }),
    }),
  },
}));

vi.mock('@shared/schema', () => ({
  whatsappOutbox: { createdAt: 'createdAt', id: 'id' },
}));

vi.mock('drizzle-orm', () => ({
  eq: (a: any, b: any) => ({ a, b }),
  desc: (x: any) => x,
}));

beforeEach(() => {
  inserted.length = 0;
  updated.length = 0;
  delete process.env.WHATSAPP_PROVIDER;
  delete process.env.WHATSAPP_TRUSTEE_NUMBER;
});

describe('whatsapp-notifier', () => {
  it('persists pending row when no provider configured', async () => {
    process.env.WHATSAPP_TRUSTEE_NUMBER = '+15555550100';
    const { sendWhatsAppToTrustee, whatsappStatus } = await import('../../artifacts/api-server/src/services/whatsapp-notifier');

    const status = whatsappStatus();
    expect(status.provider).toBe('none');
    expect(status.configured).toBe(false);

    const res = await sendWhatsAppToTrustee({
      body: 'hello trustee',
      priority: 'high',
    });

    expect(inserted.length).toBe(1);
    expect(inserted[0].toRecipient).toBe('+15555550100');
    expect(inserted[0].provider).toBe('none');
    expect(inserted[0].status).toBe('pending');
    // Body should be prefixed with the priority emoji.
    expect(inserted[0].body).toContain('hello trustee');
    expect(res.status).toBe('pending');
    expect(res.ok).toBe(false);
    expect(res.rowId).toBe(inserted[0].id);
  });

  it('marks the row failed and returns no-recipient when number missing', async () => {
    const { sendWhatsAppToTrustee } = await import('../../artifacts/api-server/src/services/whatsapp-notifier');
    const res = await sendWhatsAppToTrustee({ body: 'noop', priority: 'low' });
    // Row is still persisted for audit, but immediately marked failed.
    expect(inserted.length).toBe(1);
    expect(inserted[0].toRecipient).toBe('unconfigured');
    expect(updated.length).toBe(1);
    expect(updated[0].status).toBe('failed');
    expect(updated[0].lastError).toMatch(/not configured/i);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no-recipient');
  });
});
