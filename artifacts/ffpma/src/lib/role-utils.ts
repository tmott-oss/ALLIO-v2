// Client-side mirror of the server's resolveAppRoleFromWpRoles. Keeps
// the storefront in step with the WordPress roles the user actually
// runs in production (Ultimate Member + Price by User Role) instead
// of collapsing healer / healer_wholesaler / tricia / shop_manager /
// info_member into "doctor" or "member".
//
// Priority order matches APP_ROLE_PRIORITY in lib/shared/src/schema.ts.
// Keep these two in sync.

const HEALER_PATTERNS = ["ff_healer", "healer", "um_healer"];
const DOCTOR_PATTERNS = [
  "ff_doctor", "doctor", "um_doctor",
  "practitioner", "um_practitioner",
  "wellness_practitioner", "healthcare_provider",
];
const CLINIC_PATTERNS = ["ff_clinic", "clinic_owner", "clinic", "um_clinic", "clinic_manager"];
const WHOLESALE_PATTERNS = ["wholesale_customer", "wholesaler", "wholesale"];

export type AppRole =
  | "admin"
  | "doctor"
  | "clinic"
  | "member"
  | "shop_manager"
  | "healer"
  | "healer_wholesaler"
  | "tricia"
  | "info_member";

export function resolveAppRole(wpRoles: string[]): AppRole {
  const r = wpRoles.map(x => x.toLowerCase());
  const has = (s: string) => r.includes(s);
  const hasAny = (list: string[]) => list.some(s => has(s));

  // Hard commerce-blocking override: info_member is a no-purchase
  // role, so it MUST win over every commerce tier (doctor / healer /
  // clinic / wholesale). A stale WP install that leaves
  // wholesale_customer or ff_healer attached to an info_only_member
  // can otherwise bypass the no-purchase contract. admin /
  // shop_manager stay above it so back-office UIs keep working.
  if (has("administrator") || has("admin")) return "admin";
  if (has("shop_manager")) return "shop_manager";
  if (has("info_only_member") || has("info_member")) return "info_member";
  if (has("tricia")) return "tricia";

  // Compound: healer + wholesale = healer_wholesaler. Resolve BEFORE
  // doctor/clinic checks so a mixed-role user (e.g. ff_doctor +
  // ff_healer + wholesale_customer) lands in the wholesaler tier —
  // that is the contract with WP price-by-user-role.
  const isHealer = hasAny(HEALER_PATTERNS) || r.some(x => x.includes("healer"));
  const isWholesale = hasAny(WHOLESALE_PATTERNS) || r.some(x => x.includes("wholesale"));
  if (isHealer && isWholesale) return "healer_wholesaler";

  if (hasAny(DOCTOR_PATTERNS)) return "doctor";
  if (isHealer) return "healer";

  if (hasAny(CLINIC_PATTERNS) || r.some(x => x.includes("clinic"))) return "clinic";
  if (isWholesale) return "clinic";

  return "member";
}

export function isHealerOrDoctorRole(wpRoles: string[]): boolean {
  const role = resolveAppRole(wpRoles);
  return role === "doctor" || role === "healer" || role === "healer_wholesaler";
}

// Storefront commerce gate. Info-only members cannot purchase, so the
// price + buy button must be hidden everywhere their role is rendered.
const NON_PURCHASING_ROLES: AppRole[] = ["info_member"];
export function canPurchase(role: AppRole | string): boolean {
  return !NON_PURCHASING_ROLES.includes(role as AppRole);
}

// Human-readable label for Trustee dashboards and storefront badges.
export function appRoleLabel(role: AppRole | string): string {
  switch (role) {
    case "admin": return "Admin";
    case "shop_manager": return "Shop Manager";
    case "doctor": return "Doctor";
    case "healer": return "Healer";
    case "healer_wholesaler": return "Healer (Wholesaler)";
    case "clinic": return "Clinic";
    case "tricia": return "Tricia — Distro";
    case "member": return "Member";
    case "info_member": return "Info Member";
    default: return String(role);
  }
}
