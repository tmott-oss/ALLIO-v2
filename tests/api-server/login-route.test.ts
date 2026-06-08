import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import {
  registerLoginRoute,
  type FetchLike,
} from '../../artifacts/api-server/src/working-auth';
import type {
  AuthUser,
  UpsertLoginInput,
  UserRepository,
} from '../../lib/shared/src/repositories/user-repository';

interface RepoCall {
  method: string;
  args: any[];
}

type FakeRepoOpts = {
  byWpUserId?: Record<string, AuthUser | null>;
  byEmail?: Record<string, AuthUser | null>;
  inserted?: AuthUser;
};

function makeFakeRepo(opts: FakeRepoOpts = {}): UserRepository & {
  calls: RepoCall[];
} {
  const calls: RepoCall[] = [];
  const byWpUserId = opts.byWpUserId ?? {};
  const byEmail = opts.byEmail ?? {};
  return {
    calls,
    async findById(id) {
      calls.push({ method: 'findById', args: [id] });
      return null;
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
      throw new Error('upsertSsoUser should not be called by login route');
    },
    async upsertLoginUser(input: UpsertLoginInput) {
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
      if (opts.inserted) {
        return {
          ...opts.inserted,
          wpUserId: input.wpUserId,
          email: input.email,
          firstName: input.firstName,
          wpRoles: input.wpRoles,
        };
      }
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

interface FetchCall {
  url: string;
  init?: any;
}

type FetchScript = Array<{
  status: number;
  body?: any;
}>;

function makeFakeFetch(script: FetchScript): {
  fetchImpl: FetchLike;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  let i = 0;
  const fetchImpl: FetchLike = async (input: any, init?: any) => {
    calls.push({ url: String(input), init });
    const step = script[i++];
    if (!step) {
      throw new Error(`Unexpected fetch call #${i} to ${input}`);
    }
    return {
      status: step.status,
      json: async () => step.body,
    };
  };
  return { fetchImpl, calls };
}

const WP_CONFIG = () => ({
  siteUrl: 'https://wp.example.com',
  username: 'svc',
  appPassword: 'pw',
});

function buildApp(
  repo: UserRepository,
  fetchImpl: FetchLike,
  opts: { wpTimeoutMs?: number } = {},
) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(
    session({
      secret: 'test-session-secret',
      resave: false,
      saveUninitialized: false,
      cookie: { secure: false },
    }),
  );
  registerLoginRoute(app, repo, {
    fetchImpl,
    getWpConfig: WP_CONFIG,
    wpTimeoutMs: opts.wpTimeoutMs,
  });
  // Echo session for assertions.
  app.get('/_session', (req: any, res) => {
    res.json({
      userId: req.session?.userId ?? null,
      user: req.session?.user ?? null,
    });
  });
  return app;
}

describe('POST /api/auth/login', () => {
  let repo: ReturnType<typeof makeFakeRepo>;

  beforeEach(() => {
    repo = makeFakeRepo();
  });

  it('returns 400 when username or password is missing', async () => {
    const { fetchImpl } = makeFakeFetch([]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'doc' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(repo.calls).toEqual([]);
  });

  it('returns 401 when WordPress login does not redirect', async () => {
    const { fetchImpl, calls } = makeFakeFetch([{ status: 200 }]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'doc', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Invalid username/);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://wp.example.com/wp-login.php');
    expect(repo.calls).toEqual([]);
  });

  it('updates the existing user row and routes a doctor to /doctors', async () => {
    const existing: AuthUser = {
      id: 'u-doc-1',
      email: 'old@example.com',
      firstName: 'Old',
      lastName: 'Name',
      wpUserId: '42',
      wpRoles: '[]',
    };
    repo = makeFakeRepo({ byWpUserId: { '42': existing } });
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      {
        status: 200,
        body: [
          {
            id: 42,
            username: 'doc',
            email: 'doc@example.com',
            name: 'Doc Smith',
            roles: ['ff_doctor'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);

    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'doc', password: 'pw' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.redirectTo).toBe('/doctors');
    expect(res.body.user).toMatchObject({
      id: 'u-doc-1',
      email: 'doc@example.com',
      firstName: 'Doc Smith',
      wpUserId: '42',
      wpRoles: ['ff_doctor'],
      wpMatchStrategy: 'fuzzy',
    });

    const upsert = repo.calls.find((c) => c.method === 'upsertLoginUser');
    expect(upsert).toBeDefined();
    expect(upsert!.args[0]).toEqual({
      wpUserId: '42',
      email: 'doc@example.com',
      firstName: 'Doc Smith',
      wpRoles: '["ff_doctor"]',
    });
    // No insert path; only upsertLoginUser should have been called.
    expect(repo.calls.map((c) => c.method)).toEqual(['upsertLoginUser']);
  });

  it('inserts a new user when none exists and routes admin to /admin', async () => {
    repo = makeFakeRepo({
      inserted: {
        id: 'new-uuid',
        email: 'admin@example.com',
        firstName: 'Admin',
        lastName: '',
        wpUserId: '7',
        wpRoles: '[]',
      },
    });
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      {
        status: 200,
        body: [
          {
            id: 7,
            username: 'admin',
            email: 'admin@example.com',
            name: 'Admin',
            roles: ['administrator'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);

    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'pw' });

    expect(res.status).toBe(200);
    expect(res.body.redirectTo).toBe('/admin');
    expect(res.body.user.id).toBe('new-uuid');
    expect(res.body.user.wpRoles).toEqual(['administrator']);

    const upsert = repo.calls.find((c) => c.method === 'upsertLoginUser')!;
    expect(upsert.args[0]).toEqual({
      wpUserId: '7',
      email: 'admin@example.com',
      firstName: 'Admin',
      wpRoles: '["administrator"]',
    });

    // The session was actually populated.
    const session = await agent.get('/_session');
    expect(session.body.userId).toBe('new-uuid');
    expect(session.body.user).toMatchObject({
      id: 'new-uuid',
      email: 'admin@example.com',
      wpUserId: '7',
      wpRoles: ['administrator'],
    });
  });

  it('routes clinic_owner to /clinic', async () => {
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      {
        status: 200,
        body: [
          {
            id: 11,
            username: 'clinic',
            email: 'clinic@example.com',
            name: 'Clinic',
            roles: ['clinic_owner'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'clinic', password: 'pw' });
    expect(res.status).toBe(200);
    expect(res.body.redirectTo).toBe('/clinic');
  });

  it('routes blake (trustee email hint) to /trustee', async () => {
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      {
        status: 200,
        body: [
          {
            id: 1,
            username: 'blake',
            email: 'blake@example.com',
            name: 'Blake',
            roles: ['subscriber'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'blake', password: 'pw' });
    expect(res.status).toBe(200);
    expect(res.body.redirectTo).toBe('/trustee');
  });

  it('falls back to /dashboard for an unrecognized role', async () => {
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      {
        status: 200,
        body: [
          {
            id: 99,
            username: 'sub',
            email: 'sub@example.com',
            name: 'Sub',
            roles: ['subscriber'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'sub', password: 'pw' });
    expect(res.status).toBe(200);
    expect(res.body.redirectTo).toBe('/dashboard');
  });

  it('rejects when fuzzy search and slug retry both fail to find an exact match', async () => {
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 302 },
      // initial ?search=blake — fuzzy, only Benjamin Blake comes back
      {
        status: 200,
        body: [
          {
            id: 100,
            username: 'benjaminblake',
            email: 'ben@example.com',
            name: 'Benjamin Blake',
            roles: ['subscriber'],
          },
        ],
      },
      // retry ?slug=blake — empty
      { status: 200, body: [] },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'blake', password: 'pw' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Could not confidently match/);
    expect(repo.calls).toEqual([]);
    // wp-login + initial fuzzy search + slug retry = 3 calls
    expect(calls).toHaveLength(3);
    expect(calls[1].url).toContain('search=blake');
    expect(calls[2].url).toContain('slug=blake');
  });

  it('recovers via slug retry when fuzzy search returns only related accounts', async () => {
    const existing: AuthUser = {
      id: 'u-blake-1',
      email: 'blake@example.com',
      firstName: 'Blake',
      lastName: '',
      wpUserId: '7',
      wpRoles: '[]',
    };
    repo = makeFakeRepo({ byWpUserId: { '7': existing } });
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 302 },
      // fuzzy ?search=blake returns the wrong row
      {
        status: 200,
        body: [
          {
            id: 100,
            username: 'benjaminblake',
            email: 'ben@example.com',
            name: 'Benjamin Blake',
            roles: ['subscriber'],
          },
        ],
      },
      // strict ?slug=blake finds the real account
      {
        status: 200,
        body: [
          {
            id: 7,
            username: 'blake',
            slug: 'blake',
            email: 'blake@example.com',
            name: 'Blake',
            roles: ['subscriber'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'blake', password: 'pw' });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user).toMatchObject({
      id: 'u-blake-1',
      email: 'blake@example.com',
      wpUserId: '7',
      wpMatchStrategy: 'slug',
    });
    expect(res.body.redirectTo).toBe('/trustee');
    expect(calls).toHaveLength(3);
    expect(calls[2].url).toContain('slug=blake');
  });

  it('recovers via email retry when the username is an email and slug lookup fails', async () => {
    const { fetchImpl, calls } = makeFakeFetch([
      { status: 302 },
      // fuzzy ?search=blake@example.com returns a partial match (wrong row)
      {
        status: 200,
        body: [
          {
            id: 100,
            username: 'benjaminblake',
            email: 'ben@example.com',
            name: 'Benjamin Blake',
            roles: ['subscriber'],
          },
        ],
      },
      // slug retry — empty (emails aren't slugs)
      { status: 200, body: [] },
      // email retry — finds the right user
      {
        status: 200,
        body: [
          {
            id: 55,
            username: 'realuser',
            email: 'blake@example.com',
            name: 'Real User',
            roles: ['administrator'],
          },
        ],
      },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'blake@example.com', password: 'pw' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('blake@example.com');
    expect(res.body.user.wpMatchStrategy).toBe('email');
    expect(res.body.redirectTo).toBe('/trustee');
    expect(calls).toHaveLength(4);
    expect(calls[2].url).toContain('slug=');
    expect(calls[3].url).toContain('search=');
    expect(calls[3].url).toContain('%40');
  });

  it('returns 504 when the wp-login.php request hangs past the timeout', async () => {
    const calls: FetchCall[] = [];
    const fetchImpl: FetchLike = async (input: any, init?: any) => {
      calls.push({ url: String(input), init });
      // Never resolves on its own — relies on the AbortController timeout.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener?.('abort', () => {
          const err: any = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };
    const app = buildApp(repo, fetchImpl, { wpTimeoutMs: 25 });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'doc', password: 'pw' });
    expect(res.status).toBe(504);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/slow to respond|try again/i);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://wp.example.com/wp-login.php');
    expect(repo.calls).toEqual([]);
  });

  it('returns 504 when a WP user-search call hangs past the timeout', async () => {
    const calls: FetchCall[] = [];
    let step = 0;
    const fetchImpl: FetchLike = async (input: any, init?: any) => {
      calls.push({ url: String(input), init });
      step++;
      if (step === 1) {
        // wp-login.php — success
        return { status: 302, json: async () => null };
      }
      // wp-json/wp/v2/users — hang until aborted
      return new Promise((_, reject) => {
        init?.signal?.addEventListener?.('abort', () => {
          const err: any = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    };
    const app = buildApp(repo, fetchImpl, { wpTimeoutMs: 25 });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'doc', password: 'pw' });
    expect(res.status).toBe(504);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/slow to respond|try again/i);
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toContain('/wp-json/wp/v2/users');
    expect(repo.calls).toEqual([]);
  });

  it('does not leak the submitted password in the response or console output when fetch throws with the request body attached', async () => {
    const submittedPassword = 'sup3r-s3cr3t-Hunter2!';
    // Mimic an undici-style failure where the outgoing request body
    // (`log=...&pwd=<plaintext>`) ends up on the thrown error.
    const fetchImpl: FetchLike = async (_input: any, init?: any) => {
      const err: any = new Error(
        `request to wp-login.php failed, body=${init?.body}`,
      );
      err.name = 'FetchError';
      err.cause = { body: init?.body };
      throw err;
    };

    const captured: string[] = [];
    const originalError = console.error;
    console.error = (...args: any[]) => {
      captured.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };

    try {
      const app = buildApp(repo, fetchImpl);
      const res = await request(app)
        .post('/api/auth/login')
        .send({ username: 'doc', password: submittedPassword });

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      // Response must not echo the raw error or the password.
      expect(JSON.stringify(res.body)).not.toContain(submittedPassword);
      expect(res.body.error).not.toMatch(/pwd=/);
      expect(res.body.error).toBe('Login failed. Please try again.');

      // Captured console output must not contain the plaintext password.
      const allLogs = captured.join('\n');
      expect(allLogs).not.toContain(submittedPassword);
      expect(allLogs).not.toMatch(new RegExp(`pwd=${submittedPassword}`));
    } finally {
      console.error = originalError;
    }
  });

  it('returns 401 when WordPress returns no users at all', async () => {
    const { fetchImpl } = makeFakeFetch([
      { status: 302 },
      { status: 200, body: [] },
      // slug retry also empty
      { status: 200, body: [] },
    ]);
    const app = buildApp(repo, fetchImpl);
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'pw' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/User not found/);
    expect(repo.calls).toEqual([]);
  });
});
