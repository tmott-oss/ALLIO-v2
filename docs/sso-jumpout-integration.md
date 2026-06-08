# Allio SSO Jump-Out Integration Guide

This document describes how any external service can accept signed single-sign-on
tokens minted by the Allio platform. It is the only document a third-party
service owner needs to implement auto-login from an Allio jump-out link.

---

## Overview

When a logged-in Allio member clicks a jump-out button (e.g. "PMA Filing Manager"
or "Peptide Console"), Allio:

1. Calls `POST /api/auth/jump-out` with `{ service: "<id>" }`.
2. Mints a short-lived (5 min) HMAC-SHA256 signed token containing the member's
   identity.
3. Returns a signed URL: `https://<your-service>/api/auth/sso?token=<TOKEN>`.
4. Opens that URL in a new browser tab.

The receiving service verifies the token and creates or resumes a session for
the user — no second login prompt.

---

## Token format

```
<payloadB64url>.<sigB64url>
```

- **`payloadB64url`** — Base64URL-encoded UTF-8 JSON (no padding)
- **`sigB64url`** — HMAC-SHA256 over `payloadB64url` bytes, Base64URL-encoded (no padding)

### Payload fields

| Field | Type | Required | Description |
|---|---|---|---|
| `email` | string | ✓ | Member email — use as primary identity key |
| `wp_id` | string | ✓ | WordPress user ID from forgottenformula.com |
| `exp` | number | ✓ | Unix timestamp (seconds) — token expires at this time |
| `iat` | number | ✓ | Unix timestamp (seconds) — when the token was issued |
| `jti` | string | ✓ | **Single-use nonce — see "One-time use" below.** 32 hex chars. |
| `user_id` | string | | Allio internal user UUID (extra field, for auditing) |
| `service` | string | | Service id as registered in Allio (extra field) |
| `scopes` | string[] | | Scopes granted (extra field, for your RBAC) |

Extra fields beyond `email`, `wp_id`, `exp` are informational — verify them
only if your service uses them.

### One-time use (jti / nonce)

Every minted token includes a unique `jti` (JWT ID-style nonce). The receiving
service **must** treat tokens as single-use:

1. On receipt, check whether the `jti` is already in a short-lived cache
   (Redis, in-memory Map, or even a small DB table).
2. If present → reject with HTTP 401 `reason: "replay"`.
3. Otherwise → store `jti` with TTL ≥ token TTL (5 min) before issuing the
   session.

Minimal in-memory implementation:

```typescript
const consumedJti = new Map<string, number>(); // jti -> expiresAt (ms)

function claimJti(jti: string, expSeconds: number): boolean {
  // Sweep expired entries opportunistically
  const now = Date.now();
  for (const [k, v] of consumedJti) if (v < now) consumedJti.delete(k);
  if (consumedJti.has(jti)) return false;
  consumedJti.set(jti, expSeconds * 1000);
  return true;
}
```

For multi-instance deployments use Redis: `SET jti:<value> 1 EX 600 NX`.

---


## Shared secret

Allio and your service share an HMAC secret via an environment variable. By
default this is **`WP_SSO_SECRET`** (the same secret used by the WP↔Allio
inbound bridge). For a dedicated secret per service, Allio will set:

| Service | Allio env var | Your env var |
|---|---|---|
| PMA Filing Manager | `PMA_FILING_MANAGER_SSO_SECRET` | `ALLIO_SSO_SECRET` (or match) |
| Peptide Console | `PEPTIDE_CONSOLE_SSO_SECRET` | `ALLIO_SSO_SECRET` |
| Custom service | custom name | your choice |

The secret **must be at least 16 characters**. Rotate by updating both sides
simultaneously.

---

## Verification snippet (Node.js / TypeScript)

Copy-paste this into your service. No Allio SDK required — only Node built-ins.

```typescript
import crypto from 'crypto';

interface SsoPayload {
  email: string;
  wp_id: string;
  exp: number;
  [key: string]: unknown; // extra fields ignored
}

function b64urlDecode(s: string): Buffer | null {
  try {
    const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
  } catch {
    return null;
  }
}

type VerifyResult =
  | { ok: true; payload: SsoPayload }
  | { ok: false; reason: string };

function verifySsoToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): VerifyResult {
  if (!token || !secret || secret.length < 16) return { ok: false, reason: 'config' };
  const lastDot = token.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === token.length - 1) return { ok: false, reason: 'malformed' };

  const payloadB64 = token.slice(0, lastDot);
  const sigB64 = token.slice(lastDot + 1);

  const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  const provided = b64urlDecode(sigB64);
  if (!provided || provided.length !== expected.length) return { ok: false, reason: 'bad_signature' };
  if (!crypto.timingSafeEqual(provided, expected)) return { ok: false, reason: 'bad_signature' };

  const buf = b64urlDecode(payloadB64);
  if (!buf) return { ok: false, reason: 'bad_payload' };
  let parsed: any;
  try { parsed = JSON.parse(buf.toString('utf8')); } catch { return { ok: false, reason: 'bad_payload' }; }

  const { email, wp_id, exp } = parsed;
  if (typeof email !== 'string' || !email.includes('@')) return { ok: false, reason: 'missing_email' };
  if (!wp_id) return { ok: false, reason: 'missing_wp_id' };
  if (typeof exp !== 'number' || exp <= nowSeconds) return { ok: false, reason: 'expired' };
  if (exp - nowSeconds > 24 * 3600) return { ok: false, reason: 'exp_too_far' };

  return { ok: true, payload: parsed as SsoPayload };
}

// ---- Express route example ----

app.get('/api/auth/sso', async (req, res) => {
  const secret = process.env.ALLIO_SSO_SECRET;
  const result = verifySsoToken(req.query.token as string, secret!);
  if (!result.ok) return res.status(401).json({ error: result.reason });

  // Reject token replay BEFORE any user mutation.
  const { jti, exp } = result.payload as any;
  if (!jti || !claimJti(jti, exp)) {
    return res.status(401).json({ error: 'replay' });
  }

  const { email, wp_id } = result.payload;
  // Upsert user into your DB by email or wp_id
  const user = await db.upsertUser({ email, wpId: wp_id });
  // Set session
  req.session.userId = user.id;
  await new Promise<void>((res, rej) => req.session.save((e) => e ? rej(e) : res()));
  // Redirect
  const redirect = typeof req.query.redirect === 'string' ? req.query.redirect : '/';
  return res.redirect(302, redirect.startsWith('/') ? redirect : '/');
});
```

---

## curl smoke-test

Replace `<TOKEN>` with a token from `POST /api/auth/jump-out`:

```bash
# Mint a token from Allio (requires active session cookie)
curl -s -X POST https://<allio>/api/auth/jump-out \
  -H 'Content-Type: application/json' \
  -b 'session=...' \
  -d '{"service":"pma-filing"}' | jq .url

# Test rejection of a tampered token (expect 401)
curl -v 'https://<your-service>/api/auth/sso?token=TAMPERED.TOKEN'

# Test rejection of an expired token (expect 401 with reason "expired")
```

---

## Single-sign-out (SLO)

Both directions of logout are wired through the **same** shared secret used
for sign-in (`WP_SSO_SECRET`).

### Replit → WordPress (when a member logs out of the app)

`POST /api/auth/logout` on Allio kicks off a best-effort, fire-and-forget
POST to the WP companion endpoint and then immediately destroys the local
session and responds — a slow or unreachable WP never adds latency to the
Replit logout response:

```
POST  {WP_SITE_URL}/wp-json/allio-sso/v1/logout
Content-Type: application/json
{ "token": "<payloadB64>.<sigB64>" }
```

The token shape matches `signSsoToken({ email, wp_id, exp })` and expires in
**120 seconds**. WordPress companion handler (in your SSO mint plugin):

```php
register_rest_route('allio-sso/v1', '/logout', [
  'methods'  => 'POST',
  'permission_callback' => '__return_true',
  'callback' => function (WP_REST_Request $req) {
    $tok = (string) $req->get_param('token');
    $res = allio_sso_verify_token($tok, getenv('WP_SSO_SECRET')); // same verifier used by mint
    if (!$res['ok']) {
      return new WP_REST_Response(['ok' => false, 'reason' => $res['reason']], 401);
    }
    $wp_id = (int) $res['payload']['wp_id'];
    if ($wp_id > 0) {
      wp_destroy_all_sessions($wp_id); // forces the member to re-login on WP
    }
    return ['ok' => true];
  },
]);
```

Failures (WP unreachable, non-2xx, network timeout) are **logged only** —
they never block the Replit logout response.

### WordPress → Replit (when a member logs out of WordPress)

Hook `wp_logout` in the companion plugin and POST a freshly signed token to:

```
POST  {ALLIO_URL}/api/auth/wp-logout
Content-Type: application/json
{ "token": "<payloadB64>.<sigB64>" }
```

Allio verifies the token with the shared secret and deletes every active
session whose `sess.user.wpUserId` matches the token's `wp_id` (single SQL
`DELETE FROM sessions WHERE sess->'user'->>'wpUserId' = $1`), so the member is
signed out across every browser tab. Success response: `{ success: true,
destroyed: <count> }`.

WordPress plugin snippet:

```php
add_action('wp_logout', function ($user_id) {
  $payload = [
    'email' => wp_get_current_user()->user_email ?: 'logout@allio.local',
    'wp_id' => (int) $user_id,
    'exp'   => time() + 120,
  ];
  $token = allio_sso_sign_token($payload, getenv('WP_SSO_SECRET'));
  wp_remote_post(getenv('ALLIO_URL') . '/api/auth/wp-logout', [
    'timeout' => 3,
    'headers' => ['Content-Type' => 'application/json'],
    'body'    => wp_json_encode(['token' => $token]),
    'blocking'=> false, // fire-and-forget so logout stays snappy
  ]);
});
```

---

## Security notes

- Tokens expire in **5 minutes**. **Single-use is required** — see the
  `jti` section above. Without a replay check, a captured URL is replayable
  for up to 5 minutes.
- Always use `timingSafeEqual` for signature comparison — never `===`.
- Sanitize the `redirect` query parameter: only allow paths starting with `/`
  and not starting with `//` or `/\`.
- Allio gates jump-out minting by user role per service (e.g. PMA Filing
  Manager and Peptide Console require admin / trustee / clinic / doctor).
  Your service should still enforce its own RBAC using the `scopes` claim —
  do not blindly trust caller authorization.
- Rotate the shared secret at least annually.
