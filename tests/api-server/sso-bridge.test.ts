/**
 * Full-stack integration test for the WordPress -> Replit SSO bridge.
 *
 * Unlike `wp-sso.test.ts` (which uses a fake pool + MemoryStore), this test
 * boots an Express app with the real `connect-pg-simple` Postgres session
 * store and a real `pg.Pool` against DATABASE_URL, the way production runs.
 *
 * Flow:
 *   1. Mint a valid SSO token with WP_SSO_SECRET1.
 *   2. GET /api/auth/sso?token=... -> expect 302 + Set-Cookie connect.sid.
 *   3. Replay the cookie to GET /api/auth/user -> expect authenticated:true
 *      with the upserted user's id/email/wp_user_id.
 *   4. Confirm a row was actually written into the `sessions` table by sid.
 *   5. Mint an expired token, hit /api/auth/sso, expect 401 + NO Set-Cookie
 *      and no usable session on /api/auth/user.
 *
 * Skips when DATABASE_URL is not set.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express, { type Express } from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import request from 'supertest';
import pg from 'pg';
import { signSsoToken, registerWpSsoRoute } from '../../artifacts/api-server/src/wp-sso';

if (!process.env.DATABASE_URL && process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

const skip = !process.env.DATABASE_URL;
const SECRET = 'sso-bridge-integration-test-secret-aaaaaaaa';
const TEST_EMAIL_PREFIX = '__ssobridgetest__';

function parseSidFromSetCookie(setCookie: string[] | string | undefined): string | null {
  if (!setCookie) return null;
  const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
  const sid = arr.find((c) => c.startsWith('connect.sid='));
  if (!sid) return null;
  const raw = sid.split(';')[0].slice('connect.sid='.length);
  const decoded = decodeURIComponent(raw);
  if (decoded.startsWith('s:')) {
    const dot = decoded.indexOf('.');
    return dot > 0 ? decoded.slice(2, dot) : decoded.slice(2);
  }
  return decoded;
}

describe.skipIf(skip)('WordPress SSO bridge — full-stack integration', () => {
  const { Pool } = pg;
  const PgSession = connectPgSimple(session);
  const sslMode = (process.env.PGSSLMODE || '').toLowerCase();
  const url = process.env.DATABASE_URL || '';
  const wantsSsl =
    sslMode && sslMode !== 'disable'
      ? true
      : sslMode === 'disable'
        ? false
        : /sslmode=(require|verify-ca|verify-full|prefer)/i.test(url) ||
          /[?&]ssl=true/i.test(url) ||
          (!/localhost|127\.0\.0\.1/i.test(url) && !/sslmode=disable/i.test(url));
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
  });

  let app: Express;
  const createdUserIds: string[] = [];
  const createdSids: string[] = [];

  beforeAll(() => {
    app = express();
    app.set('trust proxy', 1);
    app.use(
      session({
        store: new PgSession({
          pool,
          tableName: 'sessions',
          createTableIfMissing: false,
        }),
        secret: 'sso-bridge-integration-session-secret',
        resave: false,
        saveUninitialized: false,
        cookie: {
          secure: false,
          httpOnly: true,
          maxAge: 60 * 60 * 1000,
          sameSite: 'lax',
        },
      }),
    );
    app.use((req: any, _res, next) => {
      req.isAuthenticated = () =>
        !!(req.session && req.session.userId && req.session.user);
      if (req.session?.user) req.user = req.session.user;
      next();
    });
    registerWpSsoRoute(app, pool, { getSecret: () => SECRET });
    app.get('/api/auth/user', (req: any, res) => {
      if (req.isAuthenticated()) {
        res.json({ authenticated: true, user: req.user });
      } else {
        res.json({ authenticated: false });
      }
    });
  });

  afterAll(async () => {
    try {
      if (createdSids.length > 0) {
        await pool.query('DELETE FROM sessions WHERE sid = ANY($1::text[])', [
          createdSids,
        ]);
      }
      if (createdUserIds.length > 0) {
        await pool.query('DELETE FROM users WHERE id = ANY($1::text[])', [
          createdUserIds,
        ]);
      }
      await pool.query('DELETE FROM users WHERE email LIKE $1', [
        `${TEST_EMAIL_PREFIX}%`,
      ]);
    } finally {
      await pool.end();
    }
  });

  it('mints a token, follows /api/auth/sso 302, and the session cookie reflects the upserted user', async () => {
    const stamp = Date.now();
    const email = `${TEST_EMAIL_PREFIX}${stamp}@example.invalid`;
    const wpId = 900_000_000 + (stamp % 1_000_000);
    const token = signSsoToken(
      { email, wp_id: wpId, exp: Math.floor(Date.now() / 1000) + 300 },
      SECRET,
    );

    const ssoRes = await request(app).get(
      `/api/auth/sso?token=${encodeURIComponent(token)}`,
    );
    expect(ssoRes.status).toBe(302);
    expect(ssoRes.headers.location).toBe('/');

    const setCookie = ssoRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(setCookie?.some((c) => c.startsWith('connect.sid='))).toBe(true);

    const sid = parseSidFromSetCookie(setCookie);
    expect(sid).toBeTruthy();
    if (sid) createdSids.push(sid);

    // The new user was actually written.
    const userQ = await pool.query(
      'SELECT id, email, wp_user_id FROM users WHERE wp_user_id = $1 LIMIT 1',
      [String(wpId)],
    );
    expect(userQ.rows).toHaveLength(1);
    const dbUser = userQ.rows[0];
    createdUserIds.push(dbUser.id);
    expect(dbUser.email).toBe(email);

    // The Postgres session store actually has a row for this sid carrying our user.
    const sessionQ = await pool.query(
      'SELECT sess FROM sessions WHERE sid = $1 LIMIT 1',
      [sid],
    );
    expect(sessionQ.rows).toHaveLength(1);
    expect(sessionQ.rows[0].sess?.userId).toBe(dbUser.id);
    expect(sessionQ.rows[0].sess?.user?.email).toBe(email);

    // Replay the cookie: /api/auth/user should report the upserted member.
    const cookieHeader = (setCookie ?? [])
      .map((c) => c.split(';')[0])
      .join('; ');
    const meRes = await request(app)
      .get('/api/auth/user')
      .set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.authenticated).toBe(true);
    expect(meRes.body.user.id).toBe(dbUser.id);
    expect(meRes.body.user.email).toBe(email);
    expect(meRes.body.user.wpUserId).toBe(String(wpId));
  });

  it('does not issue a session cookie for an expired token', async () => {
    const stamp = Date.now() + 1;
    const email = `${TEST_EMAIL_PREFIX}exp_${stamp}@example.invalid`;
    const wpId = 800_000_000 + (stamp % 1_000_000);
    const expiredToken = signSsoToken(
      { email, wp_id: wpId, exp: Math.floor(Date.now() / 1000) - 60 },
      SECRET,
    );

    const ssoRes = await request(app).get(
      `/api/auth/sso?token=${encodeURIComponent(expiredToken)}`,
    );
    expect(ssoRes.status).toBe(401);
    expect(ssoRes.body.reason).toBe('expired');

    const setCookie = ssoRes.headers['set-cookie'] as unknown as
      | string[]
      | undefined;
    // saveUninitialized:false means a rejected request must not mint connect.sid.
    expect(setCookie?.some((c) => c.startsWith('connect.sid='))).toBeFalsy();

    // No user row should have been created for the rejected token.
    const userQ = await pool.query(
      'SELECT id FROM users WHERE wp_user_id = $1 LIMIT 1',
      [String(wpId)],
    );
    expect(userQ.rows).toHaveLength(0);

    // And replaying any cookies we did get back must not authenticate.
    const cookieHeader = (setCookie ?? [])
      .map((c) => c.split(';')[0])
      .join('; ');
    const meRes = await request(app)
      .get('/api/auth/user')
      .set('Cookie', cookieHeader);
    expect(meRes.status).toBe(200);
    expect(meRes.body.authenticated).toBe(false);
  });
});
