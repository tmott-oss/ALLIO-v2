/**
 * Full-stack integration test for the legacy WordPress login fallback path
 * (`POST /api/auth/login` in `working-auth.ts`).
 *
 * Unlike `login-route.test.ts` (which mounts only `registerLoginRoute` against
 * an in-memory `express-session` MemoryStore and a fake repo), this test boots
 * the *real* `setupWorkingAuth` against the real `DATABASE_URL` Postgres
 * session store the way production runs, with only the outbound WordPress
 * `fetch` calls (wp-login.php + REST users) stubbed out for hermeticity.
 *
 * Flow:
 *   1. setupWorkingAuth(app) — registers session(PgSession), middleware,
 *      and /api/auth/login + /api/auth/user.
 *   2. POST /api/auth/login with valid creds:
 *      - stub wp-login.php -> 302
 *      - stub wp-json/wp/v2/users?search=... -> exact-match user row
 *      Expect 200, a `connect.sid` Set-Cookie, a row in the `sessions`
 *      table for that sid, and a follow-up GET /api/auth/user using the
 *      cookie returns authenticated:true with the upserted user.
 *   3. POST /api/auth/login when wp-login.php responds non-302 -> 401
 *      and NO connect.sid Set-Cookie (saveUninitialized:false).
 *
 * Skips when DATABASE_URL is not set.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import express, { type Express } from 'express';
import request from 'supertest';
import pg from 'pg';
import { setupWorkingAuth } from '../../artifacts/api-server/src/working-auth';

if (!process.env.DATABASE_URL && process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

const skip = !process.env.DATABASE_URL;
const TEST_EMAIL_PREFIX = '__loginroutetest__';

type FetchHandler = (
  input: any,
  init?: any,
) => Promise<{ status: number; json: () => Promise<any> }> | { status: number; json: () => Promise<any> };

let fetchHandler: FetchHandler | null = null;
let originalFetch: typeof globalThis.fetch | undefined;

function installFetchStub() {
  originalFetch = globalThis.fetch;
  // The route under test only calls fetch(url, init).then(r => r.status / r.json()).
  // A minimal Response-shaped object is enough.
  globalThis.fetch = (async (input: any, init?: any) => {
    if (!fetchHandler) {
      throw new Error(`Unexpected fetch in login integration test: ${String(input)}`);
    }
    const out = await fetchHandler(input, init);
    return out as unknown as Response;
  }) as typeof globalThis.fetch;
}

function restoreFetch() {
  if (originalFetch) {
    globalThis.fetch = originalFetch;
  }
}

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

describe.skipIf(skip)('POST /api/auth/login — full-stack integration (WordPress fallback)', () => {
  const { Pool } = pg;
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

  // Independent pool used purely for assertions/cleanup; setupWorkingAuth
  // creates its own pool internally for the session store and repo.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: wantsSsl ? { rejectUnauthorized: false } : undefined,
  });

  let app: Express;
  const createdSids: string[] = [];
  const createdUserIds: string[] = [];
  const ENV_KEYS = [
    'WP_SITE_URL',
    'WP_USERNAME',
    'WP_APPLICATION_PASSWORD',
    'SESSION_SECRET',
  ] as const;
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeAll(() => {
    // Snapshot env vars we mutate so other tests in the same worker aren't
    // contaminated by our overrides.
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];

    // Provide a stable WordPress config so getWpConfig() inside the route
    // returns predictable URLs we can match against in the fetch stub.
    process.env.WP_SITE_URL = 'https://wp.test.invalid';
    process.env.WP_USERNAME = 'svc';
    process.env.WP_APPLICATION_PASSWORD = 'pw';
    if (!process.env.SESSION_SECRET) {
      process.env.SESSION_SECRET = 'login-route-integration-session-secret';
    }

    installFetchStub();

    app = express();
    app.use(express.json());
    setupWorkingAuth(app);
  });

  afterEach(() => {
    fetchHandler = null;
  });

  afterAll(async () => {
    restoreFetch();
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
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

  it('sets a connect.sid cookie backed by the real PgSession store that authenticates a follow-up /api/auth/user', async () => {
    const stamp = Date.now();
    const email = `${TEST_EMAIL_PREFIX}${stamp}@example.invalid`;
    const wpId = 700_000_000 + (stamp % 1_000_000);
    const username = `loginroutetest_${stamp}`;

    fetchHandler = async (input: any) => {
      const u = String(input);
      if (u.startsWith('https://wp.test.invalid/wp-login.php')) {
        return { status: 302, json: async () => ({}) };
      }
      if (u.startsWith('https://wp.test.invalid/wp-json/wp/v2/users')) {
        return {
          status: 200,
          json: async () => [
            {
              id: wpId,
              username,
              email,
              name: 'Login Route Test',
              roles: ['administrator'],
            },
          ],
        };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username, password: 'correct-horse' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.redirectTo).toBe('/admin');
    expect(loginRes.body.user).toMatchObject({
      email,
      wpUserId: String(wpId),
      wpRoles: ['administrator'],
    });

    const setCookie = loginRes.headers['set-cookie'] as unknown as string[] | undefined;
    expect(setCookie?.some((c) => c.startsWith('connect.sid='))).toBe(true);

    const sid = parseSidFromSetCookie(setCookie);
    expect(sid).toBeTruthy();
    if (sid) createdSids.push(sid);

    // The user row was actually upserted in the real users table.
    const userQ = await pool.query(
      'SELECT id, email, wp_user_id FROM users WHERE wp_user_id = $1 LIMIT 1',
      [String(wpId)],
    );
    expect(userQ.rows).toHaveLength(1);
    const dbUser = userQ.rows[0];
    createdUserIds.push(dbUser.id);
    expect(dbUser.email).toBe(email);
    expect(loginRes.body.user.id).toBe(dbUser.id);

    // The PgSession store has a row for this sid carrying our user.
    const sessionQ = await pool.query(
      'SELECT sess FROM sessions WHERE sid = $1 LIMIT 1',
      [sid],
    );
    expect(sessionQ.rows).toHaveLength(1);
    expect(sessionQ.rows[0].sess?.userId).toBe(dbUser.id);
    expect(sessionQ.rows[0].sess?.user?.email).toBe(email);

    // Replaying the cookie against /api/auth/user authenticates.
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

  it('returns 401 and no connect.sid cookie when WordPress rejects the password', async () => {
    const stamp = Date.now() + 1;
    const username = `badpw_${stamp}`;
    const wpId = 600_000_000 + (stamp % 1_000_000);

    let wpUsersCalls = 0;
    fetchHandler = async (input: any) => {
      const u = String(input);
      if (u.startsWith('https://wp.test.invalid/wp-login.php')) {
        // Anything other than 302 means "bad credentials" to the route.
        return { status: 200, json: async () => ({}) };
      }
      if (u.startsWith('https://wp.test.invalid/wp-json/wp/v2/users')) {
        wpUsersCalls++;
        return { status: 200, json: async () => [] };
      }
      throw new Error(`Unexpected fetch URL: ${u}`);
    };

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username, password: 'wrong' });

    expect(loginRes.status).toBe(401);
    expect(loginRes.body.success).toBe(false);
    expect(loginRes.body.error).toMatch(/Invalid username or password/i);

    // The REST users endpoint must never be reached on a failed wp-login.
    expect(wpUsersCalls).toBe(0);

    const setCookie = loginRes.headers['set-cookie'] as unknown as string[] | undefined;
    // saveUninitialized:false means a rejected login must NOT mint connect.sid.
    expect(setCookie?.some((c) => c.startsWith('connect.sid='))).toBeFalsy();

    // No user row created for the rejected attempt.
    const userQ = await pool.query(
      'SELECT id FROM users WHERE wp_user_id = $1 LIMIT 1',
      [String(wpId)],
    );
    expect(userQ.rows).toHaveLength(0);

    // And replaying whatever (if anything) came back does not authenticate.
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
