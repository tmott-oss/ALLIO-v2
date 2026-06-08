/**
 * External SSO Services Registry
 *
 * Defines every service that Allio can mint a signed outbound jump-out link
 * for. Each entry declares where the URL comes from (env var with fallback)
 * and which env var holds the shared HMAC secret.
 *
 * To add a new service:
 *  1. Add an entry below.
 *  2. Set the corresponding env vars in production.
 *  3. The receiving service verifies the token — see docs/sso-jumpout-integration.md.
 */

export interface ExternalService {
  id: string;
  label: string;
  /** Full base URL of the external service (no trailing slash). */
  getUrl: () => string;
  /**
   * Path on the external service that consumes the SSO token.
   * The jump-out URL becomes `${getUrl()}${ssoPath}?token=…&redirect=…`.
   */
  ssoPath: string;
  /**
   * Env var name that holds the HMAC-SHA256 secret shared with this service.
   * Falls back to WP_SSO_SECRET so operators only need one secret for
   * first-party services.
   */
  secretEnvVar: string;
  /** Human-readable scopes embedded in the token for the receiver's RBAC. */
  scopes: string[];
  /**
   * If set, the calling user must have at least one of these WP roles to
   * mint a token for this service. Undefined = any authenticated user.
   */
  requiredRoles?: string[];
}

const registry: Record<string, ExternalService> = {
  'pma-filing': {
    id: 'pma-filing',
    label: 'PMA Filing Manager',
    getUrl: () =>
      process.env.PMA_FILING_MANAGER_URL?.replace(/\/$/, '') ??
      'https://pma.forgottenformula.com',
    ssoPath: '/api/auth/sso',
    secretEnvVar: 'PMA_FILING_MANAGER_SSO_SECRET',
    scopes: ['pma:read', 'pma:write'],
    // Clinic-side tool — gated to match the "Clinic Management" sidebar
    // section in app-sidebar.tsx, which only shows this entry to these
    // roles. Backend and frontend gates intentionally mirror each other.
    requiredRoles: ['admin', 'trustee', 'clinic', 'doctor', 'administrator'],
  },
  'peptide-console': {
    id: 'peptide-console',
    label: 'Peptide Console',
    getUrl: () =>
      process.env.PEPTIDE_CONSOLE_URL?.replace(/\/$/, '') ??
      'https://peptides.forgottenformula.com',
    ssoPath: '/api/auth/sso',
    secretEnvVar: 'PEPTIDE_CONSOLE_SSO_SECRET',
    scopes: ['peptide:read', 'peptide:write'],
    // Member-facing: any authenticated user can view their own peptide
    // protocols. Receiver enforces per-user data scoping via `user_id` /
    // `email` in the token payload.
  },
  'wp-shop': {
    id: 'wp-shop',
    label: 'FF Shop',
    getUrl: () =>
      process.env.WP_SHOP_URL?.replace(/\/$/, '') ?? 'https://forgottenformula.com',
    ssoPath: '/wp-json/allio/v1/sso',
    secretEnvVar: 'WP_SSO_SECRET',
    scopes: ['shop:access'],
  },
};

export function getExternalService(id: string): ExternalService | undefined {
  return registry[id];
}

export function getAllExternalServices(): ExternalService[] {
  return Object.values(registry);
}

/**
 * Resolves the HMAC secret for a service. Falls back to WP_SSO_SECRET /
 * WP_SSO_SECRET1 so first-party services work with zero extra secrets.
 */
export function resolveServiceSecret(service: ExternalService): string | undefined {
  const primary = process.env[service.secretEnvVar];
  if (primary && primary.length >= 16) return primary;
  const fallback = process.env.WP_SSO_SECRET || process.env.WP_SSO_SECRET1;
  return fallback && fallback.length >= 16 ? fallback : undefined;
}
