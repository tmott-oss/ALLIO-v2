/**
 * POST /api/auth/jump-out
 *
 * Mints a short-lived (5 min) outbound SSO token for a registered external
 * service and returns the signed URL. The frontend opens it in a new tab;
 * the receiving service verifies the token and auto-logs the user in.
 *
 * See docs/sso-jumpout-integration.md for the token format and a
 * copy-pasteable verifier snippet for any service we want to onboard.
 */

import type { Express, Request, Response } from 'express';
import crypto from 'crypto';
import { requireAuth, getUserId } from '../working-auth';
import { asyncHandler, AppError } from '../middleware/error-handler';
import { signSsoToken } from '../wp-sso';
import {
  getExternalService,
  getAllExternalServices,
  resolveServiceSecret,
  type ExternalService,
} from '../services/external-sso-registry';
import { storage } from '../storage';
import { z } from 'zod';

const JumpOutBody = z.object({
  service: z.string().min(1),
  redirect: z.string().optional(),
});

const OUTBOUND_TOKEN_TTL_SECONDS = 5 * 60;

/**
 * Returns true if the session user is allowed to mint a token for the
 * given service. Services with no `requiredRoles` are open to any
 * authenticated user (e.g. FF Shop). Otherwise the user's WP roles must
 * intersect the service's required roles.
 */
function userMayJumpOut(
  service: ExternalService,
  sessionUser: any,
): boolean {
  if (!service.requiredRoles || service.requiredRoles.length === 0) return true;
  const userRoles: string[] = Array.isArray(sessionUser?.wpRoles)
    ? sessionUser.wpRoles.map((r: unknown) => String(r).toLowerCase())
    : [];
  const required = service.requiredRoles.map((r) => r.toLowerCase());
  return userRoles.some((r) => required.includes(r));
}

export function registerJumpOutRoutes(app: Express): void {
  /**
   * POST /api/auth/jump-out
   * Body: { service: string, redirect?: string }
   * Returns: { url: string, label: string }
   */
  app.post(
    '/api/auth/jump-out',
    requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = JumpOutBody.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Invalid body: service is required', 400, 'VALIDATION_ERROR');
      }
      const { service: serviceId, redirect } = parsed.data;

      const service = getExternalService(serviceId);
      if (!service) {
        throw new AppError(`Unknown service: ${serviceId}`, 400, 'UNKNOWN_SERVICE');
      }

      const secret = resolveServiceSecret(service);
      if (!secret) {
        throw new AppError(
          `SSO secret not configured for service: ${serviceId}`,
          503,
          'SSO_NOT_CONFIGURED',
        );
      }

      const userId = getUserId(req);
      if (!userId) {
        throw new AppError('User ID not found in session', 401, 'UNAUTHORIZED');
      }

      const sessionUser = (req as any).session?.user;

      // Role / scope gating — gate BEFORE any DB lookup so an unauthorized
      // caller can't even probe whether their user record exists.
      if (!userMayJumpOut(service, sessionUser)) {
        throw new AppError(
          `User is not authorized to access service: ${serviceId}`,
          403,
          'FORBIDDEN',
        );
      }

      const email: string =
        sessionUser?.email ||
        (await storage.getUser(userId).then((u: any) => u?.email ?? ''));
      const wpId: string =
        sessionUser?.wpUserId || sessionUser?.wp_user_id || userId;

      if (!email) {
        throw new AppError('User email not found', 401, 'UNAUTHORIZED');
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const exp = nowSec + OUTBOUND_TOKEN_TTL_SECONDS;
      // jti = single-use nonce. The receiving service is contractually
      // required to remember consumed jti values for at least the token TTL
      // and reject any reuse. See docs/sso-jumpout-integration.md.
      const jti = crypto.randomBytes(16).toString('hex');

      const token = signSsoToken(
        {
          email,
          wp_id: wpId,
          exp,
          // Extra fields — ignored by the base verifier but available to
          // service-specific verifiers for auditing / scoping.
          iat: nowSec,
          jti,
          user_id: userId,
          service: serviceId,
          scopes: service.scopes,
        } as any,
        secret,
      );

      const baseUrl = service.getUrl();
      const redirectParam = redirect ? `&redirect=${encodeURIComponent(redirect)}` : '';
      const url = `${baseUrl}${service.ssoPath}?token=${encodeURIComponent(token)}${redirectParam}`;

      return res.json({ url, label: service.label });
    }),
  );

  /**
   * GET /api/auth/jump-out/services
   * Returns the list of registered external services (no secrets).
   * Useful for the frontend to build menus dynamically.
   */
  app.get(
    '/api/auth/jump-out/services',
    requireAuth,
    asyncHandler(async (_req: Request, res: Response) => {
      const services = getAllExternalServices().map((s) => ({
        id: s.id,
        label: s.label,
        url: s.getUrl(),
        scopes: s.scopes,
        configured: !!resolveServiceSecret(s),
      }));
      return res.json({ services });
    }),
  );
}
