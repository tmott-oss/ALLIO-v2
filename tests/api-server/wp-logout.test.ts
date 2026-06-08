import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  signSsoToken,
  registerWpLogoutRoute,
  notifyWordPressLogout,
  type SessionStorePool,
} from '../../artifacts/api-server/src/wp-sso';

const SECRET = 's'.repeat(48);

function makeFakePool(rowCount = 0): SessionStorePool & {
  calls: { text: string; params?: any[] }[];
} {
  const calls: { text: string; params?: any[] }[] = [];
  return {
    calls,
    async query(text: string, params?: any[]) {
      calls.push({ text, params });
      return { rowCount };
    },
  };
}

function buildApp(pool: SessionStorePool, getSecret?: () => string | undefined) {
  const app = express();
  app.use(express.json());
  registerWpLogoutRoute(app, pool, { getSecret });
  return app;
}

describe('POST /api/auth/wp-logout', () => {
  it('destroys every session matching wp_user_id and returns the count', async () => {
    const pool = makeFakePool(3);
    const app = buildApp(pool, () => SECRET);
    const token = signSsoToken(
      {
        email: 'doc@example.com',
        wp_id: 42,
        exp: Math.floor(Date.now() / 1000) + 60,
      },
      SECRET,
    );
    const res = await request(app)
      .post('/api/auth/wp-logout')
      .send({ token });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, destroyed: 3 });
    expect(pool.calls).toHaveLength(1);
    expect(pool.calls[0].text).toContain('DELETE FROM sessions');
    expect(pool.calls[0].text).toContain("sess->'user'->>'wpUserId'");
    expect(pool.calls[0].params).toEqual(['42']);
  });

  it('accepts the token from a query string as well', async () => {
    const pool = makeFakePool(1);
    const app = buildApp(pool, () => SECRET);
    const token = signSsoToken(
      { email: 'a@b.com', wp_id: 7, exp: Math.floor(Date.now() / 1000) + 60 },
      SECRET,
    );
    const res = await request(app)
      .post(`/api/auth/wp-logout?token=${encodeURIComponent(token)}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.destroyed).toBe(1);
  });

  it('returns 401 for an expired token and does not touch sessions', async () => {
    const pool = makeFakePool();
    const app = buildApp(pool, () => SECRET);
    const token = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) - 5 },
      SECRET,
    );
    const res = await request(app).post('/api/auth/wp-logout').send({ token });
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe('expired');
    expect(pool.calls).toHaveLength(0);
  });

  it('returns 401 for a bad signature', async () => {
    const pool = makeFakePool();
    const app = buildApp(pool, () => SECRET);
    const token = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) + 60 },
      'x'.repeat(48),
    );
    const res = await request(app).post('/api/auth/wp-logout').send({ token });
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe('bad_signature');
    expect(pool.calls).toHaveLength(0);
  });

  it('returns 401 when no token is supplied', async () => {
    const pool = makeFakePool();
    const app = buildApp(pool, () => SECRET);
    const res = await request(app).post('/api/auth/wp-logout').send({});
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe('malformed');
    expect(pool.calls).toHaveLength(0);
  });

  it('returns 500 when the shared secret is not configured', async () => {
    const pool = makeFakePool();
    const app = buildApp(pool, () => undefined);
    const token = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) + 60 },
      SECRET,
    );
    const res = await request(app).post('/api/auth/wp-logout').send({ token });
    expect(res.status).toBe(500);
    expect(res.body.reason).toBe('missing_secret');
    expect(pool.calls).toHaveLength(0);
  });
});

describe('notifyWordPressLogout', () => {
  it('POSTs a signed token to the WP companion endpoint', async () => {
    const fetchImpl = vi.fn(async (url: any, init: any) => {
      expect(String(url)).toBe(
        'https://wp.example.com/wp-json/allio-sso/v1/logout',
      );
      expect(init.method).toBe('POST');
      const body = JSON.parse(init.body);
      expect(typeof body.token).toBe('string');
      expect(body.token.includes('.')).toBe(true);
      return { status: 200 };
    });
    const ok = await notifyWordPressLogout({
      wpUserId: 99,
      email: 'm@example.com',
      siteUrl: 'https://wp.example.com',
      secret: SECRET,
      fetchImpl,
    });
    expect(ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('strips trailing slashes from siteUrl', async () => {
    const fetchImpl = vi.fn(async (url: any) => {
      expect(String(url)).toBe(
        'https://wp.example.com/wp-json/allio-sso/v1/logout',
      );
      return { status: 204 };
    });
    const ok = await notifyWordPressLogout({
      wpUserId: '12',
      siteUrl: 'https://wp.example.com/',
      secret: SECRET,
      fetchImpl,
    });
    expect(ok).toBe(true);
  });

  it('returns false (and never throws) when WP returns a non-2xx', async () => {
    const fetchImpl = vi.fn(async () => ({ status: 500 }));
    const ok = await notifyWordPressLogout({
      wpUserId: 1,
      siteUrl: 'https://wp.example.com',
      secret: SECRET,
      fetchImpl,
    });
    expect(ok).toBe(false);
  });

  it('returns false (and never throws) when fetch rejects', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down');
    });
    const ok = await notifyWordPressLogout({
      wpUserId: 1,
      siteUrl: 'https://wp.example.com',
      secret: SECRET,
      fetchImpl,
    });
    expect(ok).toBe(false);
  });

  it('skips the request when wpUserId is missing', async () => {
    const fetchImpl = vi.fn();
    const ok = await notifyWordPressLogout({
      wpUserId: null,
      siteUrl: 'https://wp.example.com',
      secret: SECRET,
      fetchImpl: fetchImpl as any,
    });
    expect(ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('skips the request when configuration is missing', async () => {
    const fetchImpl = vi.fn();
    const ok = await notifyWordPressLogout({
      wpUserId: 1,
      siteUrl: 'https://wp.example.com',
      secret: 'too-short',
      fetchImpl: fetchImpl as any,
    });
    expect(ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
