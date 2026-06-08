/**
 * Outbound run-callback delivery.
 *
 * When an OPENCLAW `run-agent` command carries a `callbackUrl`, Allio POSTs the
 * terminal `agent.run.completed` / `agent.run.failed` event to that URL the
 * moment the run resolves — so the caller never has to poll `/events`.
 *
 * Delivery is BEST-EFFORT: it is bounded by a short timeout, it never throws,
 * and a failure here must never fail or roll back the underlying agent run.
 * The body is signed with `X-Allio-Signature: sha256=<hmac>` (HMAC-SHA256 of
 * the exact JSON bytes, keyed with `OPENCLAW_API_KEY`) so the receiver can
 * verify the payload came from Allio. Signing is fail-closed: with no key we
 * skip the send rather than deliver an unsigned (unverifiable) payload.
 *
 * SSRF hardening: only http(s) targets are allowed, redirects are NOT followed,
 * and the destination must not resolve to a loopback / private / link-local /
 * cloud-metadata address. The authoritative guard is `guardedLookup`, supplied
 * as the socket `lookup` so the connection is pinned to the SAME vetted address
 * that passed the check — closing the DNS-rebinding/TOCTOU window that a
 * resolve-then-fetch approach leaves open. Public hosts (the VPS webhook) pass.
 */
import { createHmac } from 'crypto';
import { lookup as dnsLookup } from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import { OPENCLAW_CONTRACT_VERSION } from '@shared/openclaw-contract';
import { logger } from '../lib/logger';

const CALLBACK_TIMEOUT_MS = 10_000;

export interface RunCallbackEvent {
  id: string;
  type: 'agent.run.completed' | 'agent.run.failed';
  sourceAgent: string | null;
  correlationId: string | null;
  workItemId: string;
  emittedAt: string;
  result?: Record<string, unknown> | null;
  error?: string | null;
}

/** Transport seam — overridable in tests so we never open real sockets there. */
export type CallbackTransport = (
  url: URL,
  body: string,
  headers: Record<string, string>,
) => Promise<{ status: number }>;

/** True for loopback / private / link-local / CGNAT / metadata-range addresses. */
function isBlockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 0 || a === 127) return true; // "this host" + loopback
    if (a === 10) return true; // RFC1918
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 169 && b === 254) return true; // link-local + 169.254.169.254 metadata
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT (RFC6598)
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::') return true; // loopback / unspecified
    if (low.startsWith('fe80')) return true; // link-local
    if (low.startsWith('fc') || low.startsWith('fd')) return true; // unique-local
    const mapped = low.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mapped) return isBlockedAddress(mapped[1]); // IPv4-mapped
    return false;
  }
  return false;
}

/**
 * Socket-level lookup that resolves the host and rejects internal targets. The
 * connection then dials the exact address returned here (no second resolution),
 * so there is no rebinding window between check and connect.
 */
function guardedLookup(
  hostname: string,
  options: any,
  callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void,
): void {
  dnsLookup(hostname, { ...(typeof options === 'object' ? options : {}), all: false }, (err, address, family) => {
    if (err) return callback(err, '', 0);
    if (isBlockedAddress(address)) {
      return callback(
        Object.assign(new Error(`refusing callback to internal target: ${hostname} -> ${address}`), {
          code: 'EBLOCKED',
        }),
        '',
        0,
      );
    }
    callback(null, address, family);
  });
}

/** Validate the scheme only; address vetting is enforced at connect via guardedLookup. */
function parseHttpUrl(rawUrl: string): URL {
  const u = new URL(rawUrl);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`unsupported callback scheme: ${u.protocol}`);
  }
  return u;
}

/** Default transport: raw http(s) POST with the SSRF-guarded lookup and a hard timeout. Does NOT follow redirects. */
const nodeTransport: CallbackTransport = (url, body, headers) =>
  new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: { ...headers, 'Content-Length': Buffer.byteLength(body).toString() },
        lookup: guardedLookup,
        timeout: CALLBACK_TIMEOUT_MS,
      },
      (res) => {
        res.resume(); // drain & free the socket; we only care about status
        resolve({ status: res.statusCode ?? 0 });
      },
    );
    req.on('timeout', () => req.destroy(new Error('callback timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });

/**
 * POST a terminal run event to the caller-supplied webhook. Resolves regardless
 * of outcome; problems are logged, never thrown.
 */
export async function deliverRunCallback(
  callbackUrl: string,
  event: RunCallbackEvent,
  transport: CallbackTransport = nodeTransport,
): Promise<void> {
  const key = process.env.OPENCLAW_API_KEY;
  if (!key) {
    // Fail-closed: an unsigned callback can't be verified by the receiver.
    logger.warn('[run-callback] skipping delivery — OPENCLAW_API_KEY not set (cannot sign)', {
      source: 'openclaw',
      url: callbackUrl,
      type: event.type,
      correlationId: event.correlationId,
    });
    return;
  }

  const body = JSON.stringify({ contractVersion: OPENCLAW_CONTRACT_VERSION, event });
  const sig = createHmac('sha256', key).update(body).digest('hex');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'allio-openclaw-bridge/1',
    'X-Allio-Event-Type': event.type,
    'X-Allio-Correlation-Id': event.correlationId ?? '',
    'X-Allio-Signature': `sha256=${sig}`,
  };

  try {
    const url = parseHttpUrl(callbackUrl);
    const { status } = await transport(url, body, headers);
    if (status < 200 || status >= 300) {
      logger.warn('[run-callback] webhook returned non-2xx', {
        source: 'openclaw',
        url: callbackUrl,
        status,
        type: event.type,
        correlationId: event.correlationId,
      });
    }
  } catch (err: any) {
    logger.warn('[run-callback] webhook delivery failed', {
      source: 'openclaw',
      url: callbackUrl,
      type: event.type,
      correlationId: event.correlationId,
      error: String(err?.message ?? err),
    });
  }
}

export const __internal = { isBlockedAddress, guardedLookup, parseHttpUrl };
