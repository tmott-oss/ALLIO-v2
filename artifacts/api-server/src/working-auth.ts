// WORKING AUTH FIX - NO SCHEMA IMPORTS NEEDED
// This bypasses all the compilation issues by using raw SQL

import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@shared/schema';
import {
  createDrizzleUserRepository,
  type UserRepository,
} from '@shared/repositories/user-repository';
import {
  createDrizzleMemberProfileRepository,
  type MemberProfileRepository,
} from '@shared/repositories/member-profile-repository';
import {
  createDrizzlePasswordResetTokenRepository,
  type PasswordResetTokenRepository,
} from '@shared/repositories/password-reset-token-repository';
import {
  notifyWordPressLogout,
  registerWpLogoutRoute,
  registerWpSsoRoute,
} from './wp-sso';

export type FetchLike = (
  input: any,
  init?: any,
) => Promise<{
  status: number;
  json: () => Promise<any>;
}>;

export interface LoginRouteOptions {
  fetchImpl?: FetchLike;
  getWpConfig?: () => {
    siteUrl?: string;
    username?: string;
    appPassword?: string;
  };
  wpTimeoutMs?: number;
}

export const DEFAULT_WP_TIMEOUT_MS = 5000;

export class WpTimeoutError extends Error {
  constructor(url: string) {
    super(`WordPress request timed out: ${url}`);
    this.name = 'WpTimeoutError';
  }
}

// Scrub anything that looks like a wp-login.php request body
// (`log=...&pwd=...`) or an inline password field from an error message
// before it reaches logs. Some fetch/undici failure shapes attach the
// outgoing request body to err.message / err.cause, which for the login
// route contains the user's plaintext WordPress password.
export function scrubError(error: any): string {
  const name = (error && error.name) || 'Error';
  const raw = error && typeof error.message === 'string' ? error.message : '';
  const scrubbed = raw
    .replace(/pwd=[^&\s"']*/gi, 'pwd=[REDACTED]')
    .replace(/("?password"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,&}]+)/gi, '$1[REDACTED]');
  return `${name}: ${scrubbed}`;
}

async function fetchWpWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: any,
  timeoutMs: number,
): Promise<{ status: number; json: () => Promise<any> }> {
  const controller = new AbortController();
  let timer: any;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      try { controller.abort(); } catch {}
      reject(new WpTimeoutError(url));
    }, timeoutMs);
  });
  try {
    const response = await Promise.race([
      fetchImpl(url, { ...(init ?? {}), signal: controller.signal }),
      timeoutPromise,
    ]);
    return response as { status: number; json: () => Promise<any> };
  } catch (err: any) {
    if (err instanceof WpTimeoutError) throw err;
    if (controller.signal.aborted || err?.name === 'AbortError') {
      throw new WpTimeoutError(url);
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const DOCTOR_HEALER_PATTERNS = [
  'doctor', 'healer', 'ff_healer', 'ff_doctor', 'practitioner',
  'um_healer', 'um_doctor', 'um_practitioner',
  'wellness_practitioner', 'healthcare_provider',
];

export function resolveLoginRedirect(
  email: string | null | undefined,
  roles: string[],
): string {
  const userEmail = (email || '').toLowerCase();
  const isBlake = userEmail.includes('blake');
  const normalizedRoles = roles.map((r) => r.toLowerCase());
  if (isBlake) return '/trustee';
  if (normalizedRoles.includes('administrator')) return '/admin';
  if (normalizedRoles.includes('clinic_owner')) return '/clinic';
  if (
    normalizedRoles.some(
      (r) =>
        DOCTOR_HEALER_PATTERNS.includes(r) ||
        r.includes('doctor') ||
        r.includes('healer'),
    )
  ) {
    return '/doctors';
  }
  return '/dashboard';
}

export function parseStoredWpRoles(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((r): r is string => typeof r === 'string');
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((r) => typeof r === 'string');
    } catch {
      return raw.split(',').map((r) => r.trim()).filter(Boolean);
    }
  }
  return [];
}

export function registerLoginRoute(
  app: any,
  userRepo: UserRepository,
  options: LoginRouteOptions = {},
) {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input: any, init?: any) => (fetch as any)(input, init));
  const getWpConfig =
    options.getWpConfig ??
    (() => ({
      siteUrl: process.env.WP_SITE_URL,
      username: process.env.WP_USERNAME,
      appPassword: process.env.WP_APPLICATION_PASSWORD,
    }));
  const wpTimeoutMs =
    typeof options.wpTimeoutMs === 'number' && options.wpTimeoutMs > 0
      ? options.wpTimeoutMs
      : DEFAULT_WP_TIMEOUT_MS;
  const callWp = (url: string, init?: any) =>
    fetchWpWithTimeout(fetchImpl, url, init, wpTimeoutMs);

  app.post('/api/auth/login', async (req: any, res: any) => {
    try {
      const { username, password } = req.body ?? {};

      if (!username || !password) {
        return res.status(400).json({
          success: false,
          error: 'Username and password required',
        });
      }

      const wpConfig = getWpConfig();

      const wpResponse = await callWp(
        `${wpConfig.siteUrl}/wp-login.php`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `log=${encodeURIComponent(username)}&pwd=${encodeURIComponent(password)}`,
          redirect: 'manual',
        },
      );

      if (wpResponse.status !== 302) {
        return res.status(401).json({
          success: false,
          error: 'Invalid username or password.',
        });
      }

      const auth = Buffer.from(
        `${wpConfig.username}:${wpConfig.appPassword}`,
      ).toString('base64');

      const searchStr = username.toLowerCase().trim();

      const fetchWpUsers = async (query: string): Promise<any[]> => {
        const result = await callWp(
          `${wpConfig.siteUrl}/wp-json/wp/v2/users?${query}&context=edit`,
          {
            headers: { Authorization: `Basic ${auth}` },
          },
        ).then((r) => r.json());
        return Array.isArray(result) ? result : [];
      };

      const findExactMatch = (users: any[]): any | undefined =>
        users.find((u: any) =>
          (u.username && u.username.toLowerCase() === searchStr) ||
          (u.email && u.email.toLowerCase() === searchStr) ||
          u.slug?.toLowerCase() === searchStr ||
          u.name?.toLowerCase() === searchStr,
        );

      const initialUsers = await fetchWpUsers(
        `search=${encodeURIComponent(username)}`,
      );

      let userData = findExactMatch(initialUsers);
      // Records which of the three WP lookup strategies actually resolved
      // the account. Surfaced on req.session.user.wpMatchStrategy and in
      // the [AUTH] success log so support can answer "how did this user
      // actually get in?" without re-running the request. See the
      // "WP lookup match strategy" section in the auth coverage doc.
      let matchStrategy: 'fuzzy' | 'slug' | 'email' | null = userData
        ? 'fuzzy'
        : null;

      // WordPress ?search=username is fuzzy and returns multiple accounts
      // (e.g. Benjamin Blake before blake). When fuzzy search returns rows
      // but none exact-match, retry with stricter lookups (?slug=, then
      // ?search=<email>) before giving up so legitimate logins with
      // non-unique names don't get locked out.
      if (!userData) {
        const slugUsers = await fetchWpUsers(
          `slug=${encodeURIComponent(searchStr)}`,
        );
        userData = findExactMatch(slugUsers);
        if (userData) matchStrategy = 'slug';

        if (!userData && searchStr.includes('@')) {
          const emailUsers = await fetchWpUsers(
            `search=${encodeURIComponent(searchStr)}`,
          );
          userData = findExactMatch(emailUsers);
          if (userData) matchStrategy = 'email';
        }
      }

      if (!userData) {
        if (initialUsers.length === 0) {
          return res.status(401).json({
            success: false,
            error: 'User not found',
          });
        }
        return res.status(401).json({
          success: false,
          error: 'Could not confidently match WordPress user profile.',
        });
      }

      const emailToUse = userData.email || `${username}@forgottenformula.com`;
      const newRoles = JSON.stringify(userData.roles || []);

      const dbUser = await userRepo.upsertLoginUser({
        wpUserId: String(userData.id),
        email: emailToUse,
        firstName: userData.name || username,
        wpRoles: newRoles,
      });

      const parsedRoles = parseStoredWpRoles(dbUser.wpRoles);

      req.session.userId = dbUser.id;
      req.session.user = {
        id: dbUser.id,
        email: dbUser.email,
        firstName: dbUser.firstName,
        lastName: dbUser.lastName,
        wpUserId: dbUser.wpUserId,
        wpRoles: parsedRoles,
        wpMatchStrategy: matchStrategy,
      };

      console.log(
        `[AUTH] login ok user=${dbUser.id} wp=${dbUser.wpUserId} email=${dbUser.email} strategy=${matchStrategy}`,
      );

      await new Promise((resolve, reject) => {
        req.session.save((err: any) => {
          if (err) reject(err);
          else resolve(true);
        });
      });

      const redirectTo = resolveLoginRedirect(
        req.session.user.email,
        req.session.user.wpRoles,
      );

      res.json({
        success: true,
        user: req.session.user,
        redirectTo,
      });
    } catch (error: any) {
      if (error instanceof WpTimeoutError) {
        console.warn('[AUTH] WP login timeout:', error.message);
        return res.status(504).json({
          success: false,
          error:
            'WordPress is slow to respond right now. Please try again in a moment.',
        });
      }
      // Never log the full error object or return raw error.message: some
      // fetch/undici failure shapes attach the request body (which for the
      // wp-login.php call contains the user's plaintext password) to the
      // error or its `cause`. Log only the error name + a scrubbed message
      // and return a generic failure to the client. See task #407.
      console.error(
        `[AUTH] Login error: ${scrubError(error)}`,
      );
      res.status(500).json({
        success: false,
        error: 'Login failed. Please try again.',
      });
    }
  });
}

export function registerForgotPasswordRoute(
  app: any,
  memberProfileRepo: MemberProfileRepository,
  passwordResetTokenRepo: PasswordResetTokenRepository,
) {
  app.post('/api/auth/forgot-password', async (req: any, res: any) => {
    try {
      const { email } = req.body ?? {};
      if (!email) {
        return res.status(400).json({ error: 'Email is required' });
      }

      const profile = await memberProfileRepo.findByEmail(email);

      if (profile) {
        const crypto = await import('crypto');
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 3600000);

        await passwordResetTokenRepo.upsert(profile.id, token, expiresAt);

        console.log(
          `[AUTH] Password reset requested for ${email} - token generated (email delivery pending integration)`,
        );
      }

      res.json({
        success: true,
        message:
          'If an account exists with that email, a reset link has been sent.',
      });
    } catch (err: any) {
      console.error('[AUTH] Forgot password error:', err.message);
      res.status(500).json({ error: 'Internal server error' });
    }
  });
}

export function registerResetPasswordRoute(
  app: any,
  passwordResetTokenRepo: PasswordResetTokenRepository,
) {
  app.post('/api/auth/reset-password', async (req: any, res: any) => {
    try {
      const { token, newPassword } = req.body ?? {};
      if (!token || !newPassword) {
        return res
          .status(400)
          .json({ error: 'Token and new password are required' });
      }

      if (newPassword.length < 8) {
        return res
          .status(400)
          .json({ error: 'Password must be at least 8 characters' });
      }

      try {
        const found = await passwordResetTokenRepo.findValid(token);

        if (!found) {
          return res
            .status(400)
            .json({ error: 'Invalid or expired reset token' });
        }

        await passwordResetTokenRepo.deleteByToken(token);

        // NOTE: Full password update requires WP REST API integration:
        // POST /wp-json/wp/v2/users/<id> { password: newPassword }
        console.log(
          `[AUTH] Password reset token validated for user ${found.userId} - WP REST API password update pending integration`,
        );
        res.json({
          success: true,
          message:
            'Password reset validated. Full WordPress integration pending.',
        });
      } catch (dbErr: any) {
        if (dbErr?.code === '42P01') {
          return res.status(400).json({
            error: 'Password reset is not yet configured. Please contact support.',
          });
        }
        throw dbErr;
      }
    } catch (err: any) {
      console.error('[AUTH] Reset password error:', err.message);
      res.status(500).json({ error: 'Internal server error' });
    }
  });
}

export function registerDevLoginRoute(app: any, userRepo: UserRepository) {
  app.post('/api/auth/dev-login', async (req: any, res: any) => {
    try {
      const { userId, email } = req.body ?? {};
      if (!userId && !email) {
        return res.status(400).json({ success: false, error: 'userId or email required' });
      }

      const dbUser = userId
        ? await userRepo.findById(userId)
        : await userRepo.findByEmail(email);

      if (!dbUser) {
        return res.status(404).json({ success: false, error: 'User not found' });
      }

      const parsedRoles = parseStoredWpRoles(dbUser.wpRoles);

      req.session.userId = dbUser.id;
      req.session.user = {
        id: dbUser.id,
        email: dbUser.email,
        firstName: dbUser.firstName,
        lastName: dbUser.lastName,
        wpUserId: dbUser.wpUserId,
        wpRoles: parsedRoles,
      };

      await new Promise((resolve, reject) => {
        req.session.save((err: any) => { if (err) reject(err); else resolve(true); });
      });

      res.json({ success: true, user: req.session.user });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });
}

const { Pool } = pg;
const PgSession = connectPgSimple(session);

export function setupWorkingAuth(app: any) {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  // Expose pool to middleware for API Key verification
  app.locals.pool = pool;

  // Drizzle-backed user repository — replaces the legacy raw-SQL access in
  // both /api/auth/login and the WordPress SSO bridge so both code paths
  // use the same shared `users` model defined in @shared/models/auth.
  const db = drizzle(pool, { schema });
  const userRepo = createDrizzleUserRepository(db);
  const memberProfileRepo = createDrizzleMemberProfileRepository(db);
  const passwordResetTokenRepo = createDrizzlePasswordResetTokenRepository(db);

  // Trust nginx proxy
  app.set('trust proxy', 1);

  // Session middleware
  app.use(
    session({
      store: new PgSession({
        pool,
        tableName: 'sessions', // Must match Drizzle definition in @shared/models/auth.ts
        createTableIfMissing: false
      }),
      secret: process.env.SESSION_SECRET || 'fallback-secret-change-me',
      resave: false,
      saveUninitialized: false,
      cookie: {
        secure: process.env.NODE_ENV === 'production', // Use secure cookies in production behind Nginx
        httpOnly: true,
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
        sameSite: 'lax'
      }
    })
  );

  // Auth middleware
  app.use((req: any, res: any, next: any) => {
    req.isAuthenticated = () => {
      return !!(req.session && req.session.userId && req.session.user);
    };

    if (req.session?.user) {
      req.user = req.session.user;
    }

    next();
  });

  // Login endpoint — implementation extracted for testability.
  registerLoginRoute(app, userRepo);

  // WordPress -> Replit SSO bridge (signed-token handoff)
  registerWpSsoRoute(app, userRepo);

  // WordPress -> Replit single-sign-out: WP destroys its session, then
  // POSTs a signed token here so we destroy every Replit session for the
  // same wpUserId. Mounted before any body-parser dependencies because
  // express.json() is registered upstream in src/index.ts.
  registerWpLogoutRoute(app, pool);

  // Profile endpoint
  app.get('/api/profile', requireAuth, (req: any, res: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    res.json({ user: req.user });
  });

  // Logout endpoint — also tells WordPress to destroy its session for this
  // user so logging out of the Replit app logs the member out everywhere.
  // The WP notify is fire-and-forget: we capture the identity, kick off the
  // POST in the background, then immediately destroy the local session and
  // respond. A slow or unreachable WP must never add latency to logout.
  app.post('/api/auth/logout', (req: any, res: any) => {
    const sessionUser = req.session?.user;
    const wpUserId = sessionUser?.wpUserId;
    const email = sessionUser?.email;

    if (wpUserId) {
      // notifyWordPressLogout already swallows its own errors, but we
      // attach a final .catch as a belt-and-braces guard against unhandled
      // rejections so an unexpected throw can never crash the process.
      notifyWordPressLogout({ wpUserId, email }).catch((notifyErr) => {
        console.warn('[AUTH] WP single-sign-out notify failed:', notifyErr);
      });
    }

    req.session.destroy((err: any) => {
      if (err) {
        return res.status(500).json({ error: 'Logout failed' });
      }
      res.json({ success: true });
    });
  });

  // User info endpoint
  app.get('/api/auth/user', (req: any, res: any) => {
    if (req.isAuthenticated()) {
      res.json({ authenticated: true, user: req.user });
    } else {
      res.json({ authenticated: false });
    }
  });

  if (process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_LOGIN !== 'false') {
    registerDevLoginRoute(app, userRepo);
    console.log('[AUTH] Dev login endpoint enabled (non-production only)');
  }

  // Forgot Password endpoint — Drizzle-backed via shared repositories.
  registerForgotPasswordRoute(app, memberProfileRepo, passwordResetTokenRepo);

  // Reset Password endpoint — Drizzle-backed via shared repositories.
  registerResetPasswordRoute(app, passwordResetTokenRepo);

  // Profile update endpoint — Drizzle-backed via the shared member profile
  // repository (replaces dynamic raw SQL against member_profiles).
  app.patch('/api/profile/update', requireAuth, async (req: any, res: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const { firstName, lastName, email } = req.body;
      const userId = req.session.userId;

      const applied = await memberProfileRepo.updateContact(userId, {
        firstName,
        lastName,
        email,
      });
      if (!applied) {
        return res.status(400).json({ error: 'No fields to update' });
      }

      if (firstName) req.session.user.firstName = firstName;
      if (lastName) req.session.user.lastName = lastName;
      if (email) req.session.user.email = email;

      res.json({ success: true, message: 'Profile updated' });
    } catch (err: any) {
      console.error('[PROFILE] Update error:', err.message);
      res.status(500).json({ error: 'Failed to update profile' });
    }
  });

  // Change password endpoint
  app.post('/api/profile/change-password', requireAuth, async (req: any, res: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) {
        return res.status(400).json({ error: 'Current and new password are required' });
      }

      if (newPassword.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters' });
      }

      const username = req.session.user.email || req.session.user.username;
      const wpResponse = await fetch(
        `${process.env.WP_SITE_URL}/wp-login.php`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `log=${encodeURIComponent(username)}&pwd=${encodeURIComponent(currentPassword)}`,
          redirect: 'manual'
        }
      );

      if (wpResponse.status !== 302) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }

      // NOTE: Full WP password update requires WordPress REST API integration
      // with application passwords or JWT auth. For now, we validate the old password
      // and log the change request. The WP REST API endpoint would be:
      // POST /wp-json/wp/v2/users/<id> { password: newPassword }
      console.log(`[AUTH] Password change validated for user ${req.session.userId} - WP REST API update pending integration`);
      res.json({ success: true, message: 'Password change request validated. Full WordPress integration pending.' });
    } catch (err: any) {
      console.error('[AUTH] Change password error:', err.message);
      res.status(500).json({ error: 'Failed to change password' });
    }
  });

  // Get addresses endpoint — Drizzle-backed.
  app.get('/api/profile/addresses', requireAuth, async (req: any, res: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const userId = req.session.userId;
      const { billing, shipping } = await memberProfileRepo.getAddresses(userId);
      res.json({ billing: billing ?? null, shipping: shipping ?? null });
    } catch (err: any) {
      console.error('[PROFILE] Get addresses error:', err.message);
      res.json({ billing: null, shipping: null });
    }
  });

  // Save address endpoint — Drizzle-backed.
  app.post('/api/profile/addresses', requireAuth, async (req: any, res: any) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const address = req.body;
      const userId = req.session.userId;
      const kind = address?.type === 'billing' ? 'billing' : 'shipping';
      await memberProfileRepo.saveAddress(userId, kind, address);
      res.json({ success: true, message: 'Address saved' });
    } catch (err: any) {
      console.error('[PROFILE] Save address error:', err.message);
      res.status(500).json({ error: 'Failed to save address' });
    }
  });

  // Clinics listing endpoint
  app.get('/api/clinics', async (req: any, res: any) => {
    try {
      const result = await pool.query(
        `SELECT id, name, pma_name as "pmaName", doctor_name as "doctorName",
                address, city, state, phone, email, website,
                pma_status as "pmaStatus", on_map as "onMap",
                created_at as "createdAt"
         FROM clinics
         WHERE pma_status = 'active' OR on_map = true
         ORDER BY name ASC`
      );
      res.json(result.rows);
    } catch (err: any) {
      console.error('[CLINICS] List error:', err.message);
      res.json([]);
    }
  });

  console.log('[AUTH] Working auth system initialized');
}

// Canonical helpers for reading the authenticated user off the request.
// Always use these instead of poking at session.passport.user.claims.sub —
// that path is undefined under the current passport serializeUser shape and
// causes silent 401s. The user object on req comes from deserializeUser in
// setupWorkingAuth and has the shape { id, email, firstName, lastName,
// wpRoles, ... }.
export function getUser(req: any): {
  id?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  wpRoles?: string[];
  [key: string]: any;
} | null {
  return (req?.user as any) ?? null;
}

export function getUserId(req: any): string | null {
  return ((req?.user as { id?: string } | undefined)?.id) ?? null;
}

// Auth middleware for protecting routes
export function requireAuth(req: any, res: any, next: any) {
  if (typeof req.isAuthenticated !== 'function') {
    return res.status(500).json({ error: 'Auth middleware not initialized — route registered before setupWorkingAuth' });
  }
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

export function requireRole(...roles: string[]) {
  return async (req: any, res: any, next: any) => {
    if (typeof req.isAuthenticated !== 'function') {
      return res.status(500).json({ error: 'Auth middleware not initialized — route registered before setupWorkingAuth' });
    }
    // API KEY FALLBACK FOR SENTINEL/INTERNAL AGENT ENDPOINTS
    if (!req.isAuthenticated()) {
      if (roles.includes('admin')) {
        const pool = req.app?.locals?.pool;
        if (pool) {
          const authHeader = req.headers['authorization'];
          if (authHeader && authHeader.startsWith('Bearer allio_')) {
            const crypto = await import('crypto');
            const rawKey = authHeader.substring(7);
            const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');

            try {
              const result = await pool.query(
                'SELECT id, permissions FROM api_keys WHERE key_hash = $1 AND is_active = true',
                [keyHash]
              );

              if (result.rows.length > 0) {
                const key = result.rows[0];
                // Fire and forget updating the last access time
                pool.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [key.id]).catch(() => { });

                req.apiKeyId = key.id;
                req.apiKeyPermissions = Array.isArray(key.permissions) ? key.permissions : JSON.parse(key.permissions || '[]');

                const method = req.method.toUpperCase();
                const needsWrite = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
                if (needsWrite && (!req.apiKeyPermissions || !req.apiKeyPermissions.includes('write'))) {
                  return res.status(403).json({ error: 'API key lacks write permission' });
                }

                return next();
              }
            } catch (err) {
              console.error('[AUTH] API key validation error:', err);
            }
          }
        }
      }
      return res.status(401).json({ error: 'Authentication required' });
    }

    const userRoles = req.user?.wpRoles || [];
    const email = (req.user?.email || '').toLowerCase();
    const TRUSTEE_WP_ROLES = ['trustee', 'ff_trustee', 'pma_trustee'];
    const TRUSTEE_EMAIL_HINTS = ['blake', 'trustee@'];
    const isTrustee =
      userRoles.some((r: string) => TRUSTEE_WP_ROLES.includes(r)) ||
      TRUSTEE_EMAIL_HINTS.some((hint) => email.includes(hint));

    let hasRole = roles.some(role => userRoles.includes(role));

    // Trustee role only satisfies an explicit `trustee` role requirement.
    // Routes that should be Trustee-accessible must opt in via
    // `requireRole("admin", "trustee")`. This avoids global admin escalation.
    if (isTrustee && roles.includes('trustee')) {
      hasRole = true;
    }

    if (!hasRole) {
      const WP_DOCTOR_ROLES = [
        'doctor', 'physician', 'healer', 'practitioner',
        'ff_doctor', 'ff_healer',
        'um_doctor', 'um_healer', 'um_practitioner',
        'wellness_practitioner', 'healthcare_provider',
      ];
      if (userRoles.includes('administrator') || userRoles.includes('shop_manager')) {
        hasRole = roles.includes('admin');
      } else if (userRoles.some((r: string) => WP_DOCTOR_ROLES.includes(r))) {
        hasRole = roles.includes('doctor') || roles.includes('clinic');
      }
    }

    if (!hasRole) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    next();
  };

}
