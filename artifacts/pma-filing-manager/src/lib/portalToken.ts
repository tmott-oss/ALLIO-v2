const PORTAL_TOKEN_KEY = "portal_tokens";

interface PortalTokenStore {
  [pmaId: string]: string;
}

function getTokenStore(): PortalTokenStore {
  try {
    const raw = localStorage.getItem(PORTAL_TOKEN_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveTokenStore(store: PortalTokenStore) {
  localStorage.setItem(PORTAL_TOKEN_KEY, JSON.stringify(store));
}

export function setPortalToken(pmaId: number | string, token: string) {
  const store = getTokenStore();
  store[String(pmaId)] = token;
  saveTokenStore(store);
}

export function getPortalToken(pmaId: number | string): string | null {
  const store = getTokenStore();
  return store[String(pmaId)] || null;
}

export function clearPortalToken(pmaId: number | string) {
  const store = getTokenStore();
  delete store[String(pmaId)];
  saveTokenStore(store);
}

export function getPortalHeaders(pmaId: number | string): Record<string, string> {
  const token = getPortalToken(pmaId);
  if (token) {
    return { "x-portal-token": token };
  }
  return {};
}

export function hasPortalToken(pmaId: number | string): boolean {
  return !!getPortalToken(pmaId);
}

const PORTAL_INVITE_KEY = "portal_invites";

function getInviteStore(): PortalTokenStore {
  try {
    const raw = localStorage.getItem(PORTAL_INVITE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveInviteStore(store: PortalTokenStore) {
  localStorage.setItem(PORTAL_INVITE_KEY, JSON.stringify(store));
}

export function setPortalInvite(pmaId: number | string, invite: string) {
  const store = getInviteStore();
  store[String(pmaId)] = invite;
  saveInviteStore(store);
}

export function getPortalInvite(pmaId: number | string): string | null {
  const store = getInviteStore();
  return store[String(pmaId)] || null;
}

/**
 * Returns the invite signature for a pmaId, preferring the `invite` query
 * param on the current URL, falling back to anything previously stored
 * locally. Returns null when the visitor has no proof of legitimate access.
 */
export function readInviteFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("invite");
    return v && /^[0-9a-f]{64}$/i.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function buildPortalUrl(pmaId: number | string, invite?: string | null): string {
  const base = `${window.location.origin}/portal/${pmaId}`;
  return invite ? `${base}?invite=${encodeURIComponent(invite)}` : base;
}
