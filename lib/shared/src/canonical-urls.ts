/**
 * Canonical URL map for the FFPMA app and the WordPress storefront.
 *
 * Single source of truth consumed by:
 *  - the FFPMA app (artifacts/ffpma) for outbound links
 *  - the API server's WordPress URL sync job
 *
 * Use the `canonical*` helpers when emitting any URL that crosses the
 * app <-> WordPress boundary so the two stay in lockstep.
 */

const stripTrailingSlash = (url: string) => url.replace(/\/+$/, "");

export const CANONICAL_APP_HOST = "https://app.forgottenformula.com";
export const CANONICAL_WP_HOST = "https://www.forgottenformula.com";

export const CANONICAL_APP_PATHS = {
  memberPortal: "/member",
  // NOTE: There is no in-app "/member-signup" route. Member signup is owned by
  // WordPress (see CANONICAL_WP_PATHS.memberSignupClinic). The legacy in-app
  // /join + /join/:slug routes now redirect out to the WordPress flow.
  doctorPortal: "/doctors",
  doctorSignup: "/doctor/signup",
  doctorReferralJoin: "/join", // /join/:doctorCode -> redirects to WP member-signup-clinic
  clinicPortal: "/clinic",
  clinicLocator: "/clinic-locator",
  products: "/products",
  productDetail: "/products", // /products/:slug
  library: "/library",
  protocols: "/protocols",
} as const;

export const CANONICAL_WP_PATHS = {
  memberSignupClinic: "/member-signup-clinic", // ?clinic_id=XXX
  doctorSignup: "/doctor-signup",
  shop: "/shop",
  product: "/product", // /product/:slug
  myAccount: "/my-account",
} as const;

export type CanonicalAppPath = keyof typeof CANONICAL_APP_PATHS;
export type CanonicalWpPath = keyof typeof CANONICAL_WP_PATHS;

function getAppHost(override?: string): string {
  return stripTrailingSlash(override || CANONICAL_APP_HOST);
}

function getWpHost(override?: string): string {
  return stripTrailingSlash(override || CANONICAL_WP_HOST);
}

export function canonicalAppUrl(
  pathKey: CanonicalAppPath,
  suffix: string = "",
  appHost?: string,
): string {
  const base = `${getAppHost(appHost)}${CANONICAL_APP_PATHS[pathKey]}`;
  return suffix ? `${base}${suffix.startsWith("/") ? "" : "/"}${suffix}` : base;
}

export function canonicalWpUrl(
  pathKey: CanonicalWpPath,
  query: Record<string, string | number | undefined> = {},
  wpHost?: string,
): string {
  const base = `${getWpHost(wpHost)}${CANONICAL_WP_PATHS[pathKey]}`;
  const entries = Object.entries(query).filter(([, v]) => v !== undefined && v !== "");
  if (entries.length === 0) return base;
  const qs = entries.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  return `${base}?${qs}`;
}

/**
 * Canonical clinic member-signup URL on WordPress.
 * Always uses CANONICAL_WP_HOST and the canonical query parameter shape.
 */
export function canonicalClinicSignupUrl(wpClinicId: number | string, wpHost?: string): string {
  return canonicalWpUrl("memberSignupClinic", { clinic_id: wpClinicId }, wpHost);
}

/**
 * Default "house" clinic id used to attribute unattributed/organic signups
 * that land on a public CTA without a doctor referral code in the URL.
 *
 * Today this is the corporate retail tracking clinic (id 4). Flip the value
 * by setting `VITE_DEFAULT_HOUSE_CLINIC_ID` at build time:
 *   - any clinic id string/number => attributes signups to that clinic
 *   - "none" or "" => emit the signup URL with no clinic_id (unattributed)
 *
 * Keep this in one place so attribution can be changed without a code edit
 * to every CTA.
 */
export const DEFAULT_HOUSE_CLINIC_ID = "4";

/**
 * Canonical member-signup URL for public CTAs that don't have a doctor
 * referral code (landing page, guest shop, wp-login, forgot-password, etc).
 *
 * Pass `null` (or `""`) to emit the URL with no clinic_id so the signup is
 * left unattributed. Omit the argument to fall back to DEFAULT_HOUSE_CLINIC_ID.
 */
export function canonicalDefaultMemberSignupUrl(
  houseClinicId: string | number | null | undefined = DEFAULT_HOUSE_CLINIC_ID,
  wpHost?: string,
): string {
  if (houseClinicId === null || houseClinicId === undefined || houseClinicId === "") {
    return canonicalWpUrl("memberSignupClinic", {}, wpHost);
  }
  return canonicalClinicSignupUrl(houseClinicId, wpHost);
}

/**
 * Canonical doctor referral URL inside the FFPMA app.
 */
export function canonicalDoctorReferralUrl(doctorCode: string, appHost?: string): string {
  return canonicalAppUrl("doctorReferralJoin", doctorCode, appHost);
}

/**
 * High-traffic links that members and clinics follow regularly. The URL sync
 * job spot-checks each of these against the canonical app and reconciles any
 * WordPress page that still embeds the wrong target.
 */
export interface HighTrafficLink {
  key: string;
  label: string;
  /** Canonical destination on the app side. */
  canonicalUrl: (appHost?: string, wpHost?: string) => string;
  /** WordPress page slug whose published content should point at the canonical URL. */
  wpPageSlug?: string;
  /** Substrings that, when found in WP page HTML, indicate stale references to rewrite. */
  staleNeedles?: string[];
}

export const HIGH_TRAFFIC_LINKS: HighTrafficLink[] = [
  {
    key: "member_portal",
    label: "Member Portal",
    canonicalUrl: (app) => canonicalAppUrl("memberPortal", "", app),
    wpPageSlug: "member-portal",
    staleNeedles: ["/member-old", "forgottenformula.com/member"],
  },
  {
    key: "member_signup",
    label: "Member Signup",
    // Member signup lives on WordPress (member-signup-clinic). Any in-app
    // mention should funnel users to the canonical WP URL.
    canonicalUrl: (_app, wp) => canonicalWpUrl("memberSignupClinic", {}, wp),
    wpPageSlug: "become-a-member",
    staleNeedles: ["/signup", "/member-signup-old", "/join", "app.forgottenformula.com/member-signup"],
  },
  {
    key: "clinic_portal",
    label: "Clinic Portal",
    canonicalUrl: (app) => canonicalAppUrl("clinicPortal", "", app),
    wpPageSlug: "clinic-portal",
    staleNeedles: ["/clinic-old"],
  },
  {
    key: "clinic_locator",
    label: "Clinic Locator",
    canonicalUrl: (app) => canonicalAppUrl("clinicLocator", "", app),
    wpPageSlug: "find-a-clinic",
    staleNeedles: ["/find-clinic"],
  },
  {
    key: "doctor_portal",
    label: "Doctor Portal",
    canonicalUrl: (app) => canonicalAppUrl("doctorPortal", "", app),
    wpPageSlug: "doctor-portal",
    staleNeedles: ["/doctor-old"],
  },
  {
    key: "doctor_signup",
    label: "Doctor Signup",
    canonicalUrl: (app) => canonicalAppUrl("doctorSignup", "", app),
    wpPageSlug: "become-a-doctor",
    staleNeedles: ["/doctor-signup-old"],
  },
  {
    key: "products",
    label: "Products",
    canonicalUrl: (app) => canonicalAppUrl("products", "", app),
    wpPageSlug: "products",
    staleNeedles: ["/shop-legacy"],
  },
];

export interface UrlDriftCheck {
  isDrifted: boolean;
  reason?: string;
  current: string | null;
  canonical: string;
}

/**
 * Compare a stored URL to its canonical form. Returns drift metadata
 * the URL sync job uses to build its report.
 */
export function checkUrlDrift(current: string | null | undefined, canonical: string): UrlDriftCheck {
  if (!current) {
    return { isDrifted: true, reason: "missing", current: current ?? null, canonical };
  }

  let parsedCurrent: URL;
  let parsedCanonical: URL;
  try {
    parsedCurrent = new URL(current);
    parsedCanonical = new URL(canonical);
  } catch {
    return { isDrifted: true, reason: "unparseable", current, canonical };
  }

  if (parsedCurrent.host !== parsedCanonical.host) {
    return { isDrifted: true, reason: "wrong_host", current, canonical };
  }
  if (
    stripTrailingSlash(parsedCurrent.pathname) !== stripTrailingSlash(parsedCanonical.pathname)
  ) {
    return { isDrifted: true, reason: "wrong_path", current, canonical };
  }
  if (parsedCurrent.searchParams.toString() !== parsedCanonical.searchParams.toString()) {
    return { isDrifted: true, reason: "wrong_query", current, canonical };
  }
  return { isDrifted: false, current, canonical };
}
