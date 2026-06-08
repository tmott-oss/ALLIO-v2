import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHmac } from 'crypto';
import { OPENCLAW_CONTRACT_VERSION } from '@shared/openclaw-contract';
import {
  deliverRunCallback,
  __internal,
  type RunCallbackEvent,
  type CallbackTransport,
} from '../agent-callback-webhook';

const { isBlockedAddress, guardedLookup, parseHttpUrl } = __internal;

const PUBLIC_URL = 'http://130.49.160.73:18789/webhooks/allio-message';

function sampleEvent(): RunCallbackEvent {
  return {
    id: 'evt-1',
    type: 'agent.run.completed',
    sourceAgent: 'PRISM',
    correlationId: 'corr-123',
    workItemId: 'wi-1',
    emittedAt: '2026-06-03T00:00:00.000Z',
    result: { ok: true },
  };
}

describe('agent-callback-webhook SSRF classifier', () => {
  it('treats the intended public VPS IP as allowed', () => {
    expect(isBlockedAddress('130.49.160.73')).toBe(false);
    expect(isBlockedAddress('8.8.8.8')).toBe(false);
  });

  it('blocks loopback / private / link-local / CGNAT / unspecified', () => {
    for (const ip of ['127.0.0.1', '0.0.0.0', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1']) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    expect(isBlockedAddress('172.15.0.1')).toBe(false);
    expect(isBlockedAddress('172.32.0.1')).toBe(false);
  });

  it('blocks IPv6 loopback / link-local / ULA / mapped-private', () => {
    for (const ip of ['::1', '::', 'fe80::1', 'fc00::1', 'fd12::3', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
    expect(isBlockedAddress('::ffff:8.8.8.8')).toBe(false);
  });

  it('parseHttpUrl rejects non-http(s) schemes', () => {
    expect(() => parseHttpUrl('ftp://example.com/x')).toThrow(/scheme/);
    expect(parseHttpUrl(PUBLIC_URL).hostname).toBe('130.49.160.73');
  });

  it('guardedLookup connects only to vetted addresses (closes TOCTOU)', async () => {
    // IP literals resolve without network I/O, so this exercises the guard deterministically.
    const allow = await new Promise<{ err: Error | null; address: string }>((resolve) => {
      guardedLookup('8.8.8.8', {}, (err, address) => resolve({ err, address }));
    });
    expect(allow.err).toBeNull();
    expect(allow.address).toBe('8.8.8.8');

    const block = await new Promise<{ err: Error | null }>((resolve) => {
      guardedLookup('127.0.0.1', {}, (err) => resolve({ err }));
    });
    expect(block.err).toBeTruthy();
    expect(String(block.err?.message)).toMatch(/internal target/);
  });
});

describe('deliverRunCallback', () => {
  const realKey = process.env.OPENCLAW_API_KEY;
  let transport: ReturnType<typeof vi.fn> & CallbackTransport;

  beforeEach(() => {
    process.env.OPENCLAW_API_KEY = 'test-secret';
    transport = vi.fn(async () => ({ status: 200 })) as any;
  });

  afterEach(() => {
    if (realKey === undefined) delete process.env.OPENCLAW_API_KEY;
    else process.env.OPENCLAW_API_KEY = realKey;
  });

  it('POSTs a signed envelope to a public callback URL', async () => {
    await deliverRunCallback(PUBLIC_URL, sampleEvent(), transport);
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, body, headers] = transport.mock.calls[0];
    expect(url.toString()).toBe(PUBLIC_URL);

    const expectedBody = JSON.stringify({ contractVersion: OPENCLAW_CONTRACT_VERSION, event: sampleEvent() });
    expect(body).toBe(expectedBody);

    const expectedSig = 'sha256=' + createHmac('sha256', 'test-secret').update(expectedBody).digest('hex');
    expect(headers['X-Allio-Signature']).toBe(expectedSig);
    expect(headers['X-Allio-Event-Type']).toBe('agent.run.completed');
    expect(headers['X-Allio-Correlation-Id']).toBe('corr-123');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('is fail-closed: no API key → does not send', async () => {
    delete process.env.OPENCLAW_API_KEY;
    await deliverRunCallback(PUBLIC_URL, sampleEvent(), transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it('rejects non-http(s) schemes before transport', async () => {
    await deliverRunCallback('ftp://example.com/hook', sampleEvent(), transport);
    expect(transport).not.toHaveBeenCalled();
  });

  it('never throws when the transport fails', async () => {
    transport.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(deliverRunCallback(PUBLIC_URL, sampleEvent(), transport)).resolves.toBeUndefined();
  });
});
