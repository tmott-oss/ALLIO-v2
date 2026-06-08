import rateLimit from "express-rate-limit";

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "Too many authentication attempts. Please try again later.", code: "RATE_LIMITED" } },
});

export const writeRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "Too many write requests. Please slow down.", code: "RATE_LIMITED" } },
});

export const readRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "Too many requests. Please try again later.", code: "RATE_LIMITED" } },
});

export const agentRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "Agent network rate limit reached.", code: "RATE_LIMITED" } },
});

export const webhookRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { message: "Too many webhook calls.", code: "RATE_LIMITED" } },
});

// ---------------------------------------------------------------------------
// PMA Portal public-endpoint limiters (Task #209)
// ---------------------------------------------------------------------------
// The portal exposes three unauthenticated endpoints that a bot could abuse:
//   - POST /api/portal/register-clinic   → creates a PMA row (spam DB)
//   - GET  /api/portal/:pmaId/token      → mints a portal HMAC token
//                                          (could be used to enumerate IDs)
//   - POST /api/portal/email-documents   → sends email to arbitrary recipient
//
// Defaults are chosen to be generous for legitimate human traffic
// (a real clinic operator going through the wizard) but tight enough to
// shut down scripted abuse. Tune via env if needed.

// register-clinic: very tight — a real human creates ~1 clinic per session.
// Allow 5 registrations per IP per hour to cover retries + family of clinics.
export const portalRegisterRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      message: "Too many clinic registrations from this network. Please wait an hour and try again, or contact support.",
      code: "RATE_LIMITED",
    },
  },
});

// /token mint: medium — the portal UI re-fetches a token on page load
// for every PMA the user opens. 60 / 15 min covers normal browsing.
export const portalTokenRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      message: "Too many portal token requests. Please slow down and try again shortly.",
      code: "RATE_LIMITED",
    },
  },
});

// email-documents: tight — sends real email, easily abused for spam relay.
// 10 per IP per hour is plenty for a clinic finishing their filing.
export const portalEmailRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      message: "Too many document email requests from this network. Please wait an hour before trying again.",
      code: "RATE_LIMITED",
    },
  },
});
