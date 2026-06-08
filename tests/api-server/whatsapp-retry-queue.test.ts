import { describe, it, expect, vi, beforeEach } from 'vitest';

interface FakeRow {
  id: string;
  toRecipient: string;
  body: string;
  provider: string;
  providerMessageId: string | null;
  priority: string | null;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: Date | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  lastAttemptAt: Date | null;
}

const rows: FakeRow[] = [];
const updates: Array<{ predicate: any; patch: any }> = [];
let lastSelectKind: 'queue' | 'byId' | 'all' = 'all';

function predicateText(p: any): string {
  try {
    return JSON.stringify(p);
  } catch {
    return String(p);
  }
}

vi.mock('../../artifacts/api-server/src/db', () => ({
  db: {
    insert: () => ({
      values: (v: any) => ({
        returning: async () => {
          const row: FakeRow = {
            id: `wa_${rows.length + 1}`,
            toRecipient: v.toRecipient,
            body: v.body,
            provider: v.provider,
            providerMessageId: null,
            priority: v.priority ?? 'normal',
            status: v.status ?? 'pending',
            attempts: 0,
            lastError: null,
            createdAt: new Date(),
            sentAt: null,
            deliveredAt: null,
            lastAttemptAt: null,
          };
          rows.push(row);
          return [row];
        },
      }),
    }),
    update: () => ({
      set: (patch: any) => ({
        where: async (predicate: any) => {
          updates.push({ predicate, patch });
          // Match the row whose id appears anywhere in the predicate's
          // serialized form. Tests use unique ids like "wa_1".
          const text = predicateText(predicate);
          const match = rows.find((r) => text.includes(`"${r.id}"`));
          if (match) Object.assign(match, patch);
          return undefined;
        },
      }),
    }),
    select: () => {
      const builder: any = {
        from: () => builder,
        where: (predicate: any) => {
          const text = predicateText(predicate);
          // Detect queue scan: contains both 'failed' and a numeric attempt cap.
          if (text.includes('"failed"') && text.includes('"attempts"')) {
            lastSelectKind = 'queue';
          } else if (rows.some((r) => text.includes(`"${r.id}"`))) {
            lastSelectKind = 'byId';
          } else {
            lastSelectKind = 'all';
          }
          // Stash the matched id for byId case
          if (lastSelectKind === 'byId') {
            const matched = rows.find((r) => text.includes(`"${r.id}"`));
            (builder as any)._byIdRow = matched;
          }
          return builder;
        },
        orderBy: () => builder,
        limit: async () => {
          if (lastSelectKind === 'queue') {
            // Mimic `attempts < WHATSAPP_RETRY_MAX_ATTEMPTS` (5).
            return rows.filter((r) => r.status === 'failed' && r.attempts < 5);
          }
          if (lastSelectKind === 'byId') {
            const r = (builder as any)._byIdRow;
            return r ? [r] : [];
          }
          return rows.slice();
        },
      };
      return builder;
    },
  },
}));

vi.mock('@shared/schema', () => ({
  whatsappOutbox: {
    createdAt: 'createdAt',
    id: 'id',
    status: 'status',
    attempts: 'attempts',
  },
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock as any);

beforeEach(() => {
  rows.length = 0;
  updates.length = 0;
  lastSelectKind = 'all';
  fetchMock.mockReset();
  process.env.WHATSAPP_PROVIDER = 'meta';
  process.env.WHATSAPP_ACCESS_TOKEN = 'tkn';
  process.env.WHATSAPP_PHONE_NUMBER_ID = 'pid';
  process.env.WHATSAPP_TRUSTEE_NUMBER = '+15555550100';
});

function pushRow(overrides: Partial<FakeRow> = {}): FakeRow {
  const base: FakeRow = {
    id: `wa_${rows.length + 1}`,
    toRecipient: '+15555550100',
    body: 'msg',
    provider: 'meta',
    providerMessageId: null,
    priority: 'normal',
    status: 'failed',
    attempts: 1,
    lastError: 'boom',
    createdAt: new Date(Date.now() - 60 * 60 * 1000),
    sentAt: null,
    deliveredAt: null,
    lastAttemptAt: new Date(Date.now() - 60 * 60 * 1000),
    ...overrides,
  };
  rows.push(base);
  return base;
}

describe('processWhatsAppRetryQueue', () => {
  it('is a no-op when no provider is configured', async () => {
    delete process.env.WHATSAPP_PROVIDER;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    pushRow();

    const { processWhatsAppRetryQueue } = await import(
      '../../artifacts/api-server/src/services/whatsapp-notifier'
    );
    const r = await processWhatsAppRetryQueue();
    expect(r.scanned).toBe(0);
    expect(r.retried).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips rows whose backoff window has not elapsed', async () => {
    pushRow({
      attempts: 1,
      lastAttemptAt: new Date(Date.now() - 30 * 1000), // 30s, < 2min backoff
    });

    const { processWhatsAppRetryQueue } = await import(
      '../../artifacts/api-server/src/services/whatsapp-notifier'
    );
    const r = await processWhatsAppRetryQueue();
    expect(r.scanned).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.retried).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retries rows whose backoff window has elapsed and marks them sent on success', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      text: async () => '',
      json: async () => ({ messages: [{ id: 'meta_msg_1' }] }),
    } as any);

    const row = pushRow({
      attempts: 1,
      lastAttemptAt: new Date(Date.now() - 10 * 60 * 1000),
    });

    const { processWhatsAppRetryQueue } = await import(
      '../../artifacts/api-server/src/services/whatsapp-notifier'
    );
    const r = await processWhatsAppRetryQueue();
    expect(r.scanned).toBe(1);
    expect(r.retried).toBe(1);
    expect(r.succeeded).toBe(1);
    expect(row.status).toBe('sent');
    expect(row.attempts).toBe(2);
    expect(row.lastAttemptAt).toBeInstanceOf(Date);
  });

  it('does not pick up rows that have hit the attempt cap', async () => {
    pushRow({
      attempts: 5, // == WHATSAPP_RETRY_MAX_ATTEMPTS
      lastAttemptAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });

    const { processWhatsAppRetryQueue } = await import(
      '../../artifacts/api-server/src/services/whatsapp-notifier'
    );
    const r = await processWhatsAppRetryQueue();
    expect(r.scanned).toBe(0);
    expect(r.retried).toBe(0);
    expect(rows[0].status).toBe('failed');
    expect(rows[0].attempts).toBe(5);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('records a failure and increments attempts when the provider rejects the retry', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => 'provider down',
      json: async () => ({}),
    } as any);

    const row = pushRow({
      attempts: 2,
      lastAttemptAt: new Date(Date.now() - 60 * 60 * 1000),
    });

    const { processWhatsAppRetryQueue } = await import(
      '../../artifacts/api-server/src/services/whatsapp-notifier'
    );
    const r = await processWhatsAppRetryQueue();
    expect(r.retried).toBe(1);
    expect(r.failed).toBe(1);
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(3);
    expect(row.lastError).toMatch(/Meta WA 500/);
  });
});
