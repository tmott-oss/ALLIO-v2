import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import session from 'express-session';
import request from 'supertest';
import { registerDevLoginRoute } from '../../artifacts/api-server/src/working-auth';
import type {
  AuthUser,
  UserRepository,
} from '../../lib/shared/src/repositories/user-repository';

interface RepoCall {
  method: string;
  args: any[];
}

type FakeRepoOpts = {
  byId?: Record<string, AuthUser | null>;
  byEmail?: Record<string, AuthUser | null>;
};

function makeFakeRepo(opts: FakeRepoOpts = {}): UserRepository & {
  calls: RepoCall[];
} {
  const calls: RepoCall[] = [];
  const byId = opts.byId ?? {};
  const byEmail = opts.byEmail ?? {};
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
      return null;
    },
    async upsertSsoUser(input) {
      calls.push({ method: 'upsertSsoUser', args: [input] });
      throw new Error('upsertSsoUser should not be called by dev-login route');
    },
    async upsertLoginUser(input) {
      calls.push({ method: 'upsertLoginUser', args: [input] });
      throw new Error('upsertLoginUser should not be called by dev-login route');
    },
  };
}

function buildApp(repo: UserRepository) {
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
  registerDevLoginRoute(app, repo);
  app.get('/_session', (req: any, res) => {
    res.json({
      userId: req.session?.userId ?? null,
      user: req.session?.user ?? null,
    });
  });
  return app;
}

describe('POST /api/auth/dev-login', () => {
  let repo: ReturnType<typeof makeFakeRepo>;

  beforeEach(() => {
    repo = makeFakeRepo();
  });

  it('returns 400 when neither userId nor email is provided', async () => {
    const app = buildApp(repo);
    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/userId or email required/);
    expect(repo.calls).toEqual([]);
  });

  it('returns 404 when the user is not found by userId', async () => {
    const app = buildApp(repo);
    const res = await request(app)
      .post('/api/auth/dev-login')
      .send({ userId: 'missing-id' });
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toMatch(/User not found/);
    expect(repo.calls).toEqual([
      { method: 'findById', args: ['missing-id'] },
    ]);
  });

  it('returns 404 when the user is not found by email', async () => {
    const app = buildApp(repo);
    const res = await request(app)
      .post('/api/auth/dev-login')
      .send({ email: 'ghost@example.com' });
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(repo.calls).toEqual([
      { method: 'findByEmail', args: ['ghost@example.com'] },
    ]);
  });

  it('logs in by userId and writes the production session shape', async () => {
    const existing: AuthUser = {
      id: 'u-doc-1',
      email: 'doc@example.com',
      firstName: 'Doc',
      lastName: 'Smith',
      wpUserId: '42',
      wpRoles: '["ff_doctor"]',
    };
    repo = makeFakeRepo({ byId: { 'u-doc-1': existing } });
    const app = buildApp(repo);
    const agent = request.agent(app);

    const res = await agent
      .post('/api/auth/dev-login')
      .send({ userId: 'u-doc-1' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user).toEqual({
      id: 'u-doc-1',
      email: 'doc@example.com',
      firstName: 'Doc',
      lastName: 'Smith',
      wpUserId: '42',
      wpRoles: ['ff_doctor'],
    });
    expect(repo.calls.map((c) => c.method)).toEqual(['findById']);

    // Session must match the production login shape: session.userId is the
    // db user id and session.user mirrors the response body.
    const sessionRes = await agent.get('/_session');
    expect(sessionRes.body.userId).toBe('u-doc-1');
    expect(sessionRes.body.user).toEqual({
      id: 'u-doc-1',
      email: 'doc@example.com',
      firstName: 'Doc',
      lastName: 'Smith',
      wpUserId: '42',
      wpRoles: ['ff_doctor'],
    });
  });

  it('logs in by email when userId is not provided', async () => {
    const existing: AuthUser = {
      id: 'u-admin-1',
      email: 'admin@example.com',
      firstName: 'Admin',
      lastName: '',
      wpUserId: '7',
      wpRoles: '["administrator"]',
    };
    repo = makeFakeRepo({ byEmail: { 'admin@example.com': existing } });
    const app = buildApp(repo);
    const agent = request.agent(app);

    const res = await agent
      .post('/api/auth/dev-login')
      .send({ email: 'admin@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({
      id: 'u-admin-1',
      email: 'admin@example.com',
      wpUserId: '7',
      wpRoles: ['administrator'],
    });
    expect(repo.calls.map((c) => c.method)).toEqual(['findByEmail']);

    const sessionRes = await agent.get('/_session');
    expect(sessionRes.body.userId).toBe('u-admin-1');
    expect(sessionRes.body.user.wpRoles).toEqual(['administrator']);
  });

  it('prefers userId lookup when both userId and email are supplied', async () => {
    const byIdUser: AuthUser = {
      id: 'u-1',
      email: 'one@example.com',
      firstName: 'One',
      lastName: '',
      wpUserId: '1',
      wpRoles: '[]',
    };
    repo = makeFakeRepo({
      byId: { 'u-1': byIdUser },
      byEmail: {
        'other@example.com': {
          id: 'u-2',
          email: 'other@example.com',
          firstName: 'Two',
          lastName: '',
          wpUserId: '2',
          wpRoles: '[]',
        },
      },
    });
    const app = buildApp(repo);
    const res = await request(app)
      .post('/api/auth/dev-login')
      .send({ userId: 'u-1', email: 'other@example.com' });

    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe('u-1');
    expect(repo.calls.map((c) => c.method)).toEqual(['findById']);
  });

  it('parses non-JSON role strings the same way the production login does', async () => {
    const existing: AuthUser = {
      id: 'u-legacy',
      email: 'legacy@example.com',
      firstName: 'Legacy',
      lastName: '',
      wpUserId: '99',
      // Legacy comma-separated roles (parseStoredWpRoles falls back to split).
      wpRoles: 'administrator, ff_doctor',
    };
    repo = makeFakeRepo({ byId: { 'u-legacy': existing } });
    const app = buildApp(repo);
    const res = await request(app)
      .post('/api/auth/dev-login')
      .send({ userId: 'u-legacy' });

    expect(res.status).toBe(200);
    expect(res.body.user.wpRoles).toEqual(['administrator', 'ff_doctor']);
  });
});
