import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import { createOpenclawBridgeRouter } from '../openclaw-bridge';
import { OPENCLAW_CONTRACT_VERSION } from '@shared/openclaw-contract';

const KEY = 'phase2-vitest-key';
let baseUrl = '';
let server: Server | null = null;

beforeAll(async () => {
  process.env.OPENCLAW_API_KEY = KEY;
  const app = express();
  app.use('/api/openclaw', createOpenclawBridgeRouter());
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server!.address();
      if (typeof addr === 'object' && addr) baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server!.close(() => resolve()));
});

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${baseUrl}${path}`, init);
}

describe('openclaw-bridge auth + contract', () => {
  it('rejects requests with no bearer token', async () => {
    const r = await call('/api/openclaw/events');
    expect(r.status).toBe(401);
    const body = await r.json();
    expect(body.error.code).toBe('UNAUTHENTICATED');
    expect(body.contractVersion).toBe(OPENCLAW_CONTRACT_VERSION);
  });

  it('rejects requests with a wrong bearer token', async () => {
    const r = await call('/api/openclaw/events', { headers: { authorization: 'Bearer nope' } });
    expect(r.status).toBe(401);
  });

  it('accepts a correctly-keyed events pull and returns the contract envelope', async () => {
    const r = await call('/api/openclaw/events?limit=1', { headers: { authorization: `Bearer ${KEY}` } });
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body.contractVersion).toBe(OPENCLAW_CONTRACT_VERSION);
    expect(Array.isArray(body.events)).toBe(true);
  });

  it('rejects off-contract command payloads with OFF_CONTRACT', async () => {
    const r = await call('/api/openclaw/commands/run-agent', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ agentId: 'lowercase-bad', title: '' }),
    });
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error.code).toBe('OFF_CONTRACT');
  });

  it('run-team requires a bearer token', async () => {
    const r = await call('/api/openclaw/commands/run-team', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'team sweep' }),
    });
    expect(r.status).toBe(401);
    const body = await r.json();
    expect(body.error.code).toBe('UNAUTHENTICATED');
  });

  it('run-team rejects an empty title with OFF_CONTRACT', async () => {
    const r = await call('/api/openclaw/commands/run-team', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: '' }),
    });
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error.code).toBe('OFF_CONTRACT');
  });

  it('run-team rejects a lowercase agentId in the target list with OFF_CONTRACT', async () => {
    const r = await call('/api/openclaw/commands/run-team', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'team sweep', agentIds: ['bad-lower'] }),
    });
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error.code).toBe('OFF_CONTRACT');
  });
});
