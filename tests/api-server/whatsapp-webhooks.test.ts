import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'crypto';

interface OutboxRow {
  id: string;
  providerMessageId: string;
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed';
  sentAt: Date | null;
  deliveredAt: Date | null;
  lastError: string | null;
}

type OutboxPatch = Partial<OutboxRow>;

const rows: OutboxRow[] = [];
const updates: Array<{ id: unknown; patch: OutboxPatch }> = [];

interface EqFilter {
  col: unknown;
  val: unknown;
}

// drizzle's `eq(col, val)` returns a SQL object whose queryChunks look like
// [StringChunk(""), <col>, StringChunk(" = "), <val>, StringChunk("")].
// The SUT only ever issues a single `eq(...)` filter per query, so pulling
// chunks 1 and 3 reliably gives us the column tag and the value the SUT
// actually intends to filter on.
function parseEqFilter(cond: unknown): EqFilter | null {
  const chunks = (cond as { queryChunks?: unknown[] } | null | undefined)
    ?.queryChunks;
  if (!Array.isArray(chunks) || chunks.length < 4) return null;
  return { col: chunks[1], val: chunks[3] };
}

vi.mock('../../artifacts/api-server/src/db', () => {
  return {
    db: {
      select: () => ({
        from: () => ({
          where: (cond: unknown) => ({
            limit: async (_n: number): Promise<OutboxRow[]> => {
              const f = parseEqFilter(cond);
              if (!f || f.col !== '__col_provider_message_id__') return [];
              const match = rows.find((r) => r.providerMessageId === f.val);
              return match ? [match] : [];
            },
          }),
        }),
      }),
      update: (_t: unknown) => ({
        set: (patch: OutboxPatch) => ({
          where: (cond: unknown): Promise<unknown[]> => {
            const f = parseEqFilter(cond);
            if (!f || f.col !== '__col_id__') return Promise.resolve([]);
            const row = rows.find((r) => r.id === f.val);
            if (row) Object.assign(row, patch);
            updates.push({ id: f.val, patch });
            return Promise.resolve([]);
          },
        }),
      }),
    },
  };
});

vi.mock('@shared/schema', () => ({
  whatsappOutbox: {
    id: '__col_id__',
    providerMessageId: '__col_provider_message_id__',
    status: 'status',
    attempts: 'attempts',
    createdAt: 'createdAt',
  },
}));

import {
  handleMetaStatusWebhook,
  handleTwilioStatusWebhook,
  verifyMetaWebhookSignature,
  verifyTwilioWebhookSignature,
} from '../../artifacts/api-server/src/services/whatsapp-notifier';

function seedRow(overrides: Partial<OutboxRow> = {}): void {
  rows.length = 0;
  updates.length = 0;
  rows.push({
    id: 'row_1',
    providerMessageId: 'wamid.ABC',
    status: 'sent',
    sentAt: new Date('2026-05-01T00:00:00Z'),
    deliveredAt: null,
    lastError: null,
    ...overrides,
  });
}

interface MetaStatusPayload {
  entry: Array<{
    changes: Array<{
      value: {
        statuses: Array<{
          id: string;
          status: string;
          timestamp: number;
          errors?: Array<{ title: string }>;
        }>;
      };
    }>;
  }>;
}

function metaStatusPayload(
  status: string,
  opts: { id?: string; ts?: number; errorTitle?: string } = {},
): MetaStatusPayload {
  const entry = {
    id: opts.id ?? 'wamid.ABC',
    status,
    timestamp: opts.ts ?? Math.floor(Date.UTC(2026, 4, 2) / 1000),
    ...(opts.errorTitle ? { errors: [{ title: opts.errorTitle }] } : {}),
  };
  return {
    entry: [
      {
        changes: [{ value: { statuses: [entry] } }],
      },
    ],
  };
}

type TwilioStatusForm = Partial<
  Record<
    | 'MessageSid'
    | 'SmsSid'
    | 'MessageStatus'
    | 'SmsStatus'
    | 'ErrorMessage'
    | 'ErrorCode',
    string
  >
>;

// The SUT signature is `Record<string, string>`, so callers must satisfy it.
// `asTwilioForm` keeps each test fixture narrowly typed while letting it flow
// into the broader signature without an `any` cast.
function asTwilioForm(form: TwilioStatusForm): Record<string, string> {
  return form as Record<string, string>;
}

describe('handleMetaStatusWebhook', () => {
  beforeEach(() => {
    seedRow();
  });

  it('promotes sent -> delivered -> read and stamps deliveredAt', async () => {
    await handleMetaStatusWebhook(metaStatusPayload('delivered'));
    expect(rows[0].status).toBe('delivered');
    expect(rows[0].deliveredAt).toBeInstanceOf(Date);

    const firstDeliveredAt = rows[0].deliveredAt;
    await handleMetaStatusWebhook(metaStatusPayload('read'));
    expect(rows[0].status).toBe('read');
    // deliveredAt should not be re-stamped once already set
    expect(rows[0].deliveredAt).toBe(firstDeliveredAt);
  });

  it('never downgrades from read back to delivered or sent', async () => {
    rows[0].status = 'read';
    rows[0].deliveredAt = new Date('2026-05-02T00:00:00Z');

    await handleMetaStatusWebhook(metaStatusPayload('delivered'));
    expect(rows[0].status).toBe('read');

    await handleMetaStatusWebhook(metaStatusPayload('sent'));
    expect(rows[0].status).toBe('read');
  });

  it('records failure when not yet delivered and includes error title', async () => {
    await handleMetaStatusWebhook(
      metaStatusPayload('failed', { errorTitle: 'Recipient unreachable' }),
    );
    expect(rows[0].status).toBe('failed');
    expect(rows[0].lastError).toBe('Recipient unreachable');
  });

  it('ignores failed status when row is already delivered', async () => {
    rows[0].status = 'delivered';
    rows[0].deliveredAt = new Date();

    await handleMetaStatusWebhook(
      metaStatusPayload('failed', { errorTitle: 'late failure' }),
    );
    expect(rows[0].status).toBe('delivered');
    expect(rows[0].lastError).toBeNull();
  });

  it('reports zero processed when payload id does not match any row', async () => {
    // Row exists but the webhook references a different message id — the
    // SUT must not touch the existing row.
    const result = await handleMetaStatusWebhook(
      metaStatusPayload('delivered', { id: 'wamid.OTHER' }),
    );
    expect(result.processed).toBe(0);
    expect(rows[0].status).toBe('sent');
    expect(rows[0].deliveredAt).toBeNull();
    expect(updates).toEqual([]);
  });

  it('stamps deliveredAt from the Meta payload timestamp', async () => {
    const ts = Math.floor(Date.UTC(2026, 5, 15, 12, 30, 0) / 1000);
    await handleMetaStatusWebhook(metaStatusPayload('delivered', { ts }));
    const stamped = rows[0].deliveredAt;
    expect(stamped).toBeInstanceOf(Date);
    expect(stamped && stamped.getTime()).toBe(ts * 1000);
  });
});

describe('handleTwilioStatusWebhook', () => {
  beforeEach(() => {
    seedRow({ providerMessageId: 'SM123' });
  });

  it('promotes sent -> delivered -> read', async () => {
    await handleTwilioStatusWebhook(
      asTwilioForm({ MessageSid: 'SM123', MessageStatus: 'delivered' }),
    );
    expect(rows[0].status).toBe('delivered');
    expect(rows[0].deliveredAt).toBeInstanceOf(Date);

    await handleTwilioStatusWebhook(
      asTwilioForm({ MessageSid: 'SM123', MessageStatus: 'read' }),
    );
    expect(rows[0].status).toBe('read');
  });

  it('never downgrades read -> delivered', async () => {
    rows[0].status = 'read';
    rows[0].deliveredAt = new Date();

    const result = await handleTwilioStatusWebhook(
      asTwilioForm({ MessageSid: 'SM123', MessageStatus: 'delivered' }),
    );
    expect(result.processed).toBe(0);
    expect(rows[0].status).toBe('read');
  });

  it('treats failed and undelivered as failure with ErrorMessage', async () => {
    await handleTwilioStatusWebhook(
      asTwilioForm({
        MessageSid: 'SM123',
        MessageStatus: 'failed',
        ErrorMessage: 'queue overflow',
      }),
    );
    expect(rows[0].status).toBe('failed');
    expect(rows[0].lastError).toBe('queue overflow');

    seedRow({ providerMessageId: 'SM123' });
    await handleTwilioStatusWebhook(
      asTwilioForm({
        MessageSid: 'SM123',
        MessageStatus: 'undelivered',
        ErrorCode: '30005',
      }),
    );
    expect(rows[0].status).toBe('failed');
    expect(rows[0].lastError).toBe('Twilio error 30005');
  });

  it('does not override delivered/read with a failure', async () => {
    rows[0].status = 'delivered';
    rows[0].deliveredAt = new Date();
    const result = await handleTwilioStatusWebhook(
      asTwilioForm({
        MessageSid: 'SM123',
        MessageStatus: 'failed',
        ErrorMessage: 'late',
      }),
    );
    expect(result.processed).toBe(0);
    expect(rows[0].status).toBe('delivered');
  });

  it('reports zero processed when MessageSid does not match any row', async () => {
    const result = await handleTwilioStatusWebhook(
      asTwilioForm({ MessageSid: 'SM_OTHER', MessageStatus: 'delivered' }),
    );
    expect(result.processed).toBe(0);
    expect(rows[0].status).toBe('sent');
    expect(rows[0].deliveredAt).toBeNull();
    expect(updates).toEqual([]);
  });

  it('ignores requests missing MessageSid or MessageStatus', async () => {
    const a = await handleTwilioStatusWebhook(
      asTwilioForm({ MessageStatus: 'delivered' }),
    );
    const b = await handleTwilioStatusWebhook(
      asTwilioForm({ MessageSid: 'SM123' }),
    );
    expect(a.processed).toBe(0);
    expect(b.processed).toBe(0);
    expect(rows[0].status).toBe('sent');
  });
});

describe('verifyMetaWebhookSignature', () => {
  const secret = 'meta-test-secret';
  const body = JSON.stringify({ hello: 'world' });
  const validHeader =
    'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

  beforeEach(() => {
    process.env.WHATSAPP_APP_SECRET = secret;
    process.env.NODE_ENV = 'test';
  });

  it('accepts a correctly signed payload', () => {
    expect(verifyMetaWebhookSignature(body, validHeader)).toBe(true);
  });

  it('rejects a payload with an invalid signature', () => {
    expect(verifyMetaWebhookSignature(body, 'sha256=deadbeef')).toBe(false);
    expect(verifyMetaWebhookSignature(body, undefined)).toBe(false);
  });

  it('rejects when secret is set in production but header missing', () => {
    process.env.NODE_ENV = 'production';
    expect(verifyMetaWebhookSignature(body, undefined)).toBe(false);
  });

  it('skips verification in non-prod when no secret configured', () => {
    delete process.env.WHATSAPP_APP_SECRET;
    process.env.NODE_ENV = 'development';
    expect(verifyMetaWebhookSignature(body, undefined)).toBe(true);
  });
});

describe('verifyTwilioWebhookSignature', () => {
  const token = 'twilio-test-token';
  const url = 'https://example.com/api/webhooks/whatsapp/twilio';
  const params: Record<string, string> = {
    MessageSid: 'SM123',
    MessageStatus: 'delivered',
  };
  const sortedKeys = Object.keys(params).sort();
  const data = sortedKeys.reduce(
    (acc, k) => acc + k + (params[k] ?? ''),
    url,
  );
  const validHeader = crypto
    .createHmac('sha1', token)
    .update(Buffer.from(data, 'utf8'))
    .digest('base64');

  beforeEach(() => {
    process.env.TWILIO_AUTH_TOKEN = token;
    process.env.NODE_ENV = 'test';
  });

  it('accepts a correctly signed callback', () => {
    expect(verifyTwilioWebhookSignature(url, params, validHeader)).toBe(true);
  });

  it('rejects when the signature does not match', () => {
    expect(verifyTwilioWebhookSignature(url, params, 'bogus==')).toBe(false);
    expect(verifyTwilioWebhookSignature(url, params, undefined)).toBe(false);
  });

  it('rejects when params have been tampered with', () => {
    const tampered: Record<string, string> = {
      ...params,
      MessageStatus: 'read',
    };
    expect(verifyTwilioWebhookSignature(url, tampered, validHeader)).toBe(false);
  });

  it('skips verification in non-prod when token is missing', () => {
    delete process.env.TWILIO_AUTH_TOKEN;
    process.env.NODE_ENV = 'development';
    expect(verifyTwilioWebhookSignature(url, params, undefined)).toBe(true);
  });
});
