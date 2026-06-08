import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import crypto from 'crypto';
import {
  signSsoToken,
  verifySsoToken,
  sanitizeRedirect,
  registerWpSsoRoute,
  parseWpRoles,
  upsertSsoUser,
  type SsoPayload,
} from '../../artifacts/api-server/src/wp-sso';
import type {
  AuthUser,
  UserRepository,
} from '../../lib/shared/src/repositories/user-repository';

const SECRET = 'a'.repeat(48);
const NOW = 1_700_000_000;

function future(seconds = 60): number {
  return NOW + seconds;
}

interface RepoCall {
  method: string;
  args: any[];
}

type FakeRepoOpts = {
  byWpUserId?: Record<string, AuthUser | null>;
  byEmail?: Record<string, AuthUser | null>;
  byId?: Record<string, AuthUser | null>;
  inserted?: AuthUser;
};

function makeFakeRepo(opts: FakeRepoOpts = {}): UserRepository & {
  calls: RepoCall[];
} {
  const calls: RepoCall[] = [];
  const byWpUserId = opts.byWpUserId ?? {};
  const byEmail = opts.byEmail ?? {};
  const byId = opts.byId ?? {};
  return {
    calls,
    async findById(id) {
      calls.push({ method: 'findById', args: [id] });
      return byId[id] ?? null;
    },
    async findByEmail(email) {
      calls.push({ method: 'findByEmail', args: [email] });
      return byEmail[email] ?? null;
    },
    async findByWpUserId(wpUserId) {
      calls.push({ method: 'findByWpUserId', args: [wpUserId] });
      return byWpUserId[wpUserId] ?? null;
    },
    async upsertSsoUser(input) {
      calls.push({ method: 'upsertSsoUser', args: [input] });
      const existing =
        byWpUserId[input.wpUserId] ?? byEmail[input.email] ?? null;
      if (existing) {
        const updated: AuthUser = {
          ...existing,
          wpUserId: input.wpUserId,
          email: input.email,
        };
        return updated;
      }
      if (opts.inserted) return opts.inserted;
      return {
        id: 'generated-id',
        email: input.email,
        firstName: '',
        lastName: '',
        wpUserId: input.wpUserId,
        wpRoles: '[]',
      };
    },
    async upsertLoginUser(input) {
      calls.push({ method: 'upsertLoginUser', args: [input] });
      const existing =
        byWpUserId[input.wpUserId] ?? byEmail[input.email] ?? null;
      if (existing) {
        return {
          ...existing,
          wpUserId: input.wpUserId,
          email: input.email,
          firstName: input.firstName,
          wpRoles: input.wpRoles,
        };
      }
      if (opts.inserted) return opts.inserted;
      return {
        id: 'generated-id',
        email: input.email,
        firstName: input.firstName,
        lastName: '',
        wpUserId: input.wpUserId,
        wpRoles: input.wpRoles,
      };
    },
  };
}

function buildApp(
  repo: UserRepository,
  getSecret?: () => string | undefined,
) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    session({
      secret: 'test-session-secret',
      resave: false,
      saveUninitialized: false,
      cookie: { secure: false },
    }),
  );
  registerWpSsoRoute(app, repo, { getSecret });
  return app;
}

// ---------------- Pure helper tests ----------------

describe('verifySsoToken', () => {
  it('accepts a freshly signed valid token', () => {
    const payload: SsoPayload = {
      email: 'user@example.com',
      wp_id: 42,
      exp: future(300),
    };
    const tok = signSsoToken(payload, SECRET);
    const r = verifySsoToken(tok, SECRET, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.payload.email).toBe('user@example.com');
  });

  it('rejects an expired token', () => {
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: NOW - 10 },
      SECRET,
    );
    const r = verifySsoToken(tok, SECRET, NOW);
    expect(r).toEqual({ ok: false, reason: 'expired' });
  });

  it('rejects a token with exp more than 24h in the future', () => {
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: NOW + 25 * 60 * 60 },
      SECRET,
    );
    const r = verifySsoToken(tok, SECRET, NOW);
    expect(r).toEqual({ ok: false, reason: 'exp_too_far' });
  });

  it('rejects a tampered signature (wrong secret)', () => {
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: future() },
      SECRET,
    );
    const r = verifySsoToken(tok, 'b'.repeat(48), NOW);
    expect(r).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects a tampered payload (signature no longer matches)', () => {
    const tok = signSsoToken(
      { email: 'good@b.com', wp_id: 1, exp: future() },
      SECRET,
    );
    const [, sig] = tok.split('.');
    const evilPayload = Buffer.from(
      JSON.stringify({ email: 'evil@b.com', wp_id: 1, exp: future() }),
    )
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const evilToken = `${evilPayload}.${sig}`;
    const r = verifySsoToken(evilToken, SECRET, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('bad_signature');
  });

  it('rejects malformed tokens', () => {
    expect(verifySsoToken('', SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(verifySsoToken('no-dot-here', SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(verifySsoToken('.onlyrhs', SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    });
    expect(verifySsoToken('onlylhs.', SECRET, NOW)).toEqual({
      ok: false,
      reason: 'malformed',
    });
  });

  it('rejects payloads missing required fields', () => {
    const partial = Buffer.from(JSON.stringify({ email: 'a@b.com' }))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const sig = crypto
      .createHmac('sha256', SECRET)
      .update(partial)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const r = verifySsoToken(`${partial}.${sig}`, SECRET, NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('missing_fields');
  });

  it('rejects when the secret is missing or too short', () => {
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: future() },
      SECRET,
    );
    expect(verifySsoToken(tok, '', NOW)).toEqual({
      ok: false,
      reason: 'missing_secret',
    });
    expect(verifySsoToken(tok, undefined, NOW)).toEqual({
      ok: false,
      reason: 'missing_secret',
    });
    expect(verifySsoToken(tok, 'short', NOW)).toEqual({
      ok: false,
      reason: 'missing_secret',
    });
  });
});

describe('sanitizeRedirect', () => {
  it('accepts safe same-origin paths', () => {
    expect(sanitizeRedirect('/dashboard')).toBe('/dashboard');
    expect(sanitizeRedirect('/doctors?x=1')).toBe('/doctors?x=1');
  });

  it('rejects open-redirect attempts', () => {
    expect(sanitizeRedirect('//evil.com')).toBe('/');
    expect(sanitizeRedirect('/\\evil.com')).toBe('/');
    expect(sanitizeRedirect('https://evil.com')).toBe('/');
    expect(sanitizeRedirect('http://evil.com')).toBe('/');
    expect(sanitizeRedirect('javascript:alert(1)')).toBe('/');
    expect(sanitizeRedirect('')).toBe('/');
    expect(sanitizeRedirect(undefined)).toBe('/');
  });

  it('rejects header-splitting attempts', () => {
    expect(sanitizeRedirect('/foo\r\nSet-Cookie: a=b')).toBe('/');
  });
});

describe('parseWpRoles', () => {
  it('parses a JSON-string role list', () => {
    expect(parseWpRoles('["ff_doctor","subscriber"]')).toEqual([
      'ff_doctor',
      'subscriber',
    ]);
  });
  it('falls back to a CSV split', () => {
    expect(parseWpRoles('ff_doctor, subscriber')).toEqual([
      'ff_doctor',
      'subscriber',
    ]);
  });
  it('passes through arrays', () => {
    expect(parseWpRoles(['administrator'])).toEqual(['administrator']);
  });
  it('returns [] for null/undefined/junk', () => {
    expect(parseWpRoles(null)).toEqual([]);
    expect(parseWpRoles(undefined)).toEqual([]);
    expect(parseWpRoles(123 as any)).toEqual([]);
  });
});

// ---------------- upsertSsoUser tests ----------------

describe('upsertSsoUser', () => {
  it('delegates to the shared repository (string-coerced wp_id)', async () => {
    const repo = makeFakeRepo();
    const result = await upsertSsoUser(repo, {
      email: 'doc@example.com',
      wp_id: 42,
      exp: future(),
    });
    expect(repo.calls).toEqual([
      {
        method: 'upsertSsoUser',
        args: [{ wpUserId: '42', email: 'doc@example.com' }],
      },
    ]);
    expect(result.email).toBe('doc@example.com');
    expect(result.wpUserId).toBe('42');
  });
});

// ---------------- Route integration tests ----------------

describe('GET /api/auth/sso', () => {
  let repo: ReturnType<typeof makeFakeRepo>;

  beforeEach(() => {
    repo = makeFakeRepo();
  });

  it('302-redirects to / on a valid token and sets a session cookie', async () => {
    const dbUser: AuthUser = {
      id: 'u-uuid-1',
      email: 'doc@example.com',
      firstName: 'Doc',
      lastName: 'Smith',
      wpUserId: '99',
      wpRoles: '["ff_doctor"]',
    };
    repo = makeFakeRepo({ byWpUserId: { '99': dbUser } });
    const app = buildApp(repo, () => SECRET);
    const tok = signSsoToken(
      { email: 'doc@example.com', wp_id: 99, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );
    const res = await request(app).get(`/api/auth/sso?token=${encodeURIComponent(tok)}`);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
    expect(res.headers['set-cookie']?.[0]).toMatch(/connect\.sid=/);
    expect(repo.calls.some((c) => c.method === 'upsertSsoUser')).toBe(true);
  });

  it('honors a safe ?redirect= query', async () => {
    repo = makeFakeRepo({
      byWpUserId: {
        '5': {
          id: 'u-2',
          email: 'h@example.com',
          firstName: '',
          lastName: '',
          wpUserId: '5',
          wpRoles: null,
        },
      },
    });
    const app = buildApp(repo, () => SECRET);
    const tok = signSsoToken(
      { email: 'h@example.com', wp_id: 5, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );
    const res = await request(app).get(
      `/api/auth/sso?token=${encodeURIComponent(tok)}&redirect=${encodeURIComponent('/dashboard?x=1')}`,
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/dashboard?x=1');
  });

  it('falls back to / on an unsafe ?redirect=', async () => {
    repo = makeFakeRepo({
      byWpUserId: {
        '5': {
          id: 'u-3',
          email: 'h@example.com',
          firstName: '',
          lastName: '',
          wpUserId: '5',
          wpRoles: null,
        },
      },
    });
    const app = buildApp(repo, () => SECRET);
    const tok = signSsoToken(
      { email: 'h@example.com', wp_id: 5, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );
    const res = await request(app).get(
      `/api/auth/sso?token=${encodeURIComponent(tok)}&redirect=${encodeURIComponent('//evil.com')}`,
    );
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
  });

  it('inserts a new user when neither wp_user_id nor email are found', async () => {
    repo = makeFakeRepo({
      inserted: {
        id: 'new-uuid',
        email: 'new@example.com',
        firstName: '',
        lastName: '',
        wpUserId: '777',
        wpRoles: '[]',
      },
    });
    const app = buildApp(repo, () => SECRET);
    const tok = signSsoToken(
      { email: 'new@example.com', wp_id: 777, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );
    const res = await request(app).get(`/api/auth/sso?token=${encodeURIComponent(tok)}`);
    expect(res.status).toBe(302);
    const upsertCall = repo.calls.find((c) => c.method === 'upsertSsoUser');
    expect(upsertCall).toBeDefined();
    expect(upsertCall!.args[0]).toEqual({ wpUserId: '777', email: 'new@example.com' });
  });

  it('returns 401 for an expired token', async () => {
    const app = buildApp(makeFakeRepo(), () => SECRET);
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) - 1 },
      SECRET,
    );
    const res = await request(app).get(`/api/auth/sso?token=${encodeURIComponent(tok)}`);
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe('expired');
  });

  it('returns 401 for a bad signature', async () => {
    const app = buildApp(makeFakeRepo(), () => SECRET);
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) + 300 },
      'z'.repeat(48),
    );
    const res = await request(app).get(`/api/auth/sso?token=${encodeURIComponent(tok)}`);
    expect(res.status).toBe(401);
    expect(res.body.reason).toBe('bad_signature');
  });

  it('returns 401 on a malformed/missing token', async () => {
    const app = buildApp(makeFakeRepo(), () => SECRET);
    const r1 = await request(app).get('/api/auth/sso');
    expect(r1.status).toBe(401);
    expect(r1.body.reason).toBe('malformed');
    const r2 = await request(app).get('/api/auth/sso?token=garbage');
    expect(r2.status).toBe(401);
    expect(r2.body.reason).toBe('malformed');
  });

  it('returns 500 when the secret is not configured', async () => {
    const app = buildApp(makeFakeRepo(), () => undefined);
    const tok = signSsoToken(
      { email: 'a@b.com', wp_id: 1, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );
    const res = await request(app).get(`/api/auth/sso?token=${encodeURIComponent(tok)}`);
    expect(res.status).toBe(500);
    expect(res.body.reason).toBe('missing_secret');
  });
});
