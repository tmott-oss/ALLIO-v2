import crypto from 'crypto';
import type { AuthUser, UserRepository } from '@shared/repositories/user-repository';

export interface SsoPayload {
  email: string;
  wp_id: number | string;
  exp: number;
}

export interface SsoVerifyOk {
  ok: true;
  payload: SsoPayload;
}
export interface SsoVerifyErr {
  ok: false;
  reason:
    | 'missing_secret'
    | 'malformed'
    | 'bad_payload'
    | 'bad_signature'
    | 'expired'
    | 'exp_too_far'
    | 'missing_fields';
}
export type SsoVerifyResult = SsoVerifyOk | SsoVerifyErr;

const MAX_EXP_WINDOW_SECONDS = 24 * 60 * 60;

function b64urlDecodeToBuffer(s: string): Buffer | null {
  try {
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
  } catch {
    return null;
  }
}

function b64urlEncode(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function signSsoToken(payload: SsoPayload, secret: string): string {
  const payloadB64 = b64urlEncode(Buffer.from(JSON.stringify(payload), 'utf8'));
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  const sigB64 = b64urlEncode(sig);
  return `${payloadB64}.${sigB64}`;
}

export function verifySsoToken(
  token: string | undefined | null,
  secret: string | undefined | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): SsoVerifyResult {
  if (!secret || typeof secret !== 'string' || secret.length < 16) {
    return { ok: false, reason: 'missing_secret' };
  }
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'malformed' };
  }
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === token.length - 1) {
    return { ok: false, reason: 'malformed' };
  }
  const payloadB64 = token.slice(0, lastDot);
  const sigB64 = token.slice(lastDot + 1);

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest();
  const providedSig = b64urlDecodeToBuffer(sigB64);
  if (!providedSig || providedSig.length !== expectedSig.length) {
    return { ok: false, reason: 'bad_signature' };
  }
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) {
    return { ok: false, reason: 'bad_signature' };
  }

  const payloadBuf = b64urlDecodeToBuffer(payloadB64);
  if (!payloadBuf) return { ok: false, reason: 'bad_payload' };
  let parsed: any;
  try {
    parsed = JSON.parse(payloadBuf.toString('utf8'));
  } catch {
    return { ok: false, reason: 'bad_payload' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'bad_payload' };
  }
  const { email, wp_id, exp } = parsed as Partial<SsoPayload>;
  if (typeof email !== 'string' || !email.includes('@')) {
    return { ok: false, reason: 'missing_fields' };
  }
  if (wp_id === undefined || wp_id === null || wp_id === '') {
    return { ok: false, reason: 'missing_fields' };
  }
  if (typeof exp !== 'number' || !Number.isFinite(exp)) {
    return { ok: false, reason: 'missing_fields' };
  }
  if (exp <= nowSeconds) {
    return { ok: false, reason: 'expired' };
  }
  if (exp - nowSeconds > MAX_EXP_WINDOW_SECONDS) {
    return { ok: false, reason: 'exp_too_far' };
  }

  return { ok: true, payload: { email, wp_id, exp } };
}

/**
 * Open-redirect guard: only same-origin paths are allowed.
 * Must start with a single "/" and not "//" or "/\".
 * Disallow protocol-relative or absolute URLs.
 */
export function sanitizeRedirect(
  raw: string | undefined | null,
  fallback: string = '/',
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  if (raw.length > 512) return fallback;
  if (!raw.startsWith('/')) return fallback;
  if (raw.startsWith('//') || raw.startsWith('/\\')) return fallback;
  // Block any embedded scheme or CR/LF that could split headers.
  if (/[\r\n\t]/.test(raw)) return fallback;
  return raw;
}

export type SsoUserRecord = AuthUser;

/**
 * Upsert a user from an SSO payload, mirroring the wp_user_id-first
 * lookup pattern used by /api/auth/login. Returns the row.
 */
export async function upsertSsoUser(
  repo: UserRepository,
  payload: SsoPayload,
): Promise<SsoUserRecord> {
  return repo.upsertSsoUser({
    wpUserId: String(payload.wp_id),
    email: payload.email,
  });
}

export function parseWpRoles(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((r) => typeof r === 'string');
  if (typeof raw === 'string') {
    try {
      const j = JSON.parse(raw);
      if (Array.isArray(j)) return j.filter((r) => typeof r === 'string');
    } catch {
      return raw
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
    }
  }
  return [];
}

/**
 * Minimal pg.Pool-like shape used by the SLO route so it can be unit-tested
 * without spinning up a real Postgres pool.
 */
export interface SessionStorePool {
  query: (text: string, params?: any[]) => Promise<{ rowCount?: number | null }>;
}

/**
 * Fetch-like callback used to POST single-sign-out notifications to
 * WordPress. Defaults to the global `fetch` when not supplied.
 */
export type LogoutFetchLike = (
  input: any,
  init?: any,
) => Promise<{ status: number; ok?: boolean; text?: () => Promise<string> }>;

export interface NotifyWordPressLogoutOptions {
  wpUserId: string | number | null | undefined;
  email?: string | null;
  siteUrl?: string;
  secret?: string;
  fetchImpl?: LogoutFetchLike;
  timeoutMs?: number;
  nowSeconds?: number;
}

/**
 * Best-effort notification to WordPress that a member just logged out of the
 * Replit app. Signs an SSO-shaped token with the existing shared secret and
 * POSTs it to the companion WP endpoint, which destroys that user's WP
 * sessions. All failures are swallowed (logged only) so logout never blocks
 * on WP being unreachable.
 *
 * Returns `true` when WordPress acknowledged the logout, `false` otherwise.
 */
export async function notifyWordPressLogout(
  opts: NotifyWordPressLogoutOptions,
): Promise<boolean> {
  const wpUserId = opts.wpUserId;
  if (wpUserId === null || wpUserId === undefined || wpUserId === '') {
    return false;
  }
  const siteUrl = opts.siteUrl ?? process.env.WP_SITE_URL;
  const secret =
    opts.secret ?? process.env.WP_SSO_SECRET ?? process.env.WP_SSO_SECRET1;
  if (!siteUrl || !secret || secret.length < 16) {
    console.warn(
      '[wp-sso] skipping WP single-sign-out: WP_SITE_URL or WP_SSO_SECRET not configured',
    );
    return false;
  }
  const fetchImpl: LogoutFetchLike =
    opts.fetchImpl ?? ((input: any, init?: any) => (fetch as any)(input, init));
  const now = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const token = signSsoToken(
    {
      email: opts.email && opts.email.includes('@') ? opts.email : 'logout@allio.local',
      wp_id: wpUserId,
      exp: now + 120,
    },
    secret,
  );
  const url = `${siteUrl.replace(/\/$/, '')}/wp-json/allio-sso/v1/logout`;
  const timeoutMs = opts.timeoutMs ?? 3000;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: controller?.signal,
    });
    if (res.status >= 200 && res.status < 300) return true;
    console.warn(
      `[wp-sso] WP single-sign-out returned status ${res.status} for wp_id=${wpUserId}`,
    );
    return false;
  } catch (err: any) {
    console.warn(
      `[wp-sso] WP single-sign-out request failed for wp_id=${wpUserId}: ${err?.message ?? err}`,
    );
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Mounts POST /api/auth/wp-logout — the inbound side of single-sign-out.
 * WordPress (or any holder of the shared secret) posts a signed token here
 * after destroying its own session; we destroy every Replit session that
 * carries the matching `wpUserId` so the member is logged out everywhere.
 *
 * Returns 200 with `{ success: true, destroyed: <count> }` on success.
 */
export function registerWpLogoutRoute(
  app: any,
  pool: SessionStorePool,
  options: {
    getSecret?: () => string | undefined;
    sessionsTable?: string;
  } = {},
) {
  const getSecret =
    options.getSecret ??
    (() => process.env.WP_SSO_SECRET || process.env.WP_SSO_SECRET1);
  const table = (options.sessionsTable ?? 'sessions').replace(/[^a-zA-Z0-9_]/g, '');

  app.post('/api/auth/wp-logout', async (req: any, res: any) => {
    try {
      const secret = getSecret();
      const token =
        (req.body && typeof req.body.token === 'string' && req.body.token) ||
        (typeof req.query?.token === 'string' ? req.query.token : '');
      const result = verifySsoToken(token, secret);
      if (!result.ok) {
        const status = result.reason === 'missing_secret' ? 500 : 401;
        if (result.reason === 'missing_secret') {
          console.error('[wp-sso] WP_SSO_SECRET is not configured for /api/auth/wp-logout');
        } else {
          console.warn(`[wp-sso] wp-logout rejected token: ${result.reason}`);
        }
        return res.status(status).json({
          success: false,
          error: 'sso_rejected',
          reason: result.reason,
        });
      }

      const wpId = String(result.payload.wp_id);
      // The session shape written by /api/auth/login and /api/auth/sso is
      //   sess.user.wpUserId = "<wp id as string>"
      // so we can purge every active session for this WP member in one DELETE.
      const delRes = await pool.query(
        `DELETE FROM ${table} WHERE sess->'user'->>'wpUserId' = $1`,
        [wpId],
      );
      return res.json({
        success: true,
        destroyed: delRes.rowCount ?? 0,
      });
    } catch (error: any) {
      console.error('[wp-sso] wp-logout error:', error);
      return res.status(500).json({
        success: false,
        error: 'wp_logout_failed',
        message: error?.message,
      });
    }
  });
}

/**
 * Mounts GET /api/auth/sso on the given Express app.
 * Mirrors the session shape of /api/auth/login.
 */
export function registerWpSsoRoute(
  app: any,
  repo: UserRepository,
  options: { getSecret?: () => string | undefined } = {},
) {
  const getSecret =
    options.getSecret ?? (() => process.env.WP_SSO_SECRET || process.env.WP_SSO_SECRET1);

  app.get('/api/auth/sso', async (req: any, res: any) => {
    try {
      const secret = getSecret();
      const token = typeof req.query?.token === 'string' ? req.query.token : '';
      const result = verifySsoToken(token, secret);
      if (!result.ok) {
        const status = result.reason === 'missing_secret' ? 500 : 401;
        if (result.reason === 'missing_secret') {
          console.error('[wp-sso] WP_SSO_SECRET (or legacy WP_SSO_SECRET1) is not configured');
        } else {
          console.warn(`[wp-sso] rejected token: ${result.reason}`);
        }
        return res.status(status).json({
          success: false,
          error: 'sso_rejected',
          reason: result.reason,
        });
      }

      const dbUser = await upsertSsoUser(repo, result.payload);
      const roles = parseWpRoles(dbUser.wpRoles);

      req.session.userId = dbUser.id;
      req.session.user = {
        id: dbUser.id,
        email: dbUser.email,
        firstName: dbUser.firstName,
        lastName: dbUser.lastName,
        wpUserId: dbUser.wpUserId,
        wpRoles: roles,
      };

      await new Promise<void>((resolve, reject) => {
        req.session.save((err: any) => (err ? reject(err) : resolve()));
      });

      const redirectTo = sanitizeRedirect(
        typeof req.query?.redirect === 'string' ? req.query.redirect : '',
        '/',
      );
      return res.redirect(302, redirectTo);
    } catch (error: any) {
      console.error('[wp-sso] error:', error);
      return res.status(500).json({
        success: false,
        error: 'sso_failed',
        message: error?.message,
      });
    }
  });
}
