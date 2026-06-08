import { useQuery } from "@tanstack/react-query";

type AuthUser = {
  id?: string | number;
  email?: string;
  wpRoles?: string[];
  [key: string]: unknown;
};

async function fetchUser(): Promise<AuthUser | null> {
  const response = await fetch("/api/auth/user", { credentials: "include" });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`${response.status}: ${response.statusText}`);
  const data = await response.json();
  if (!data || data.authenticated === false) return null;
  return (data.user || data) as AuthUser;
}

const TRUSTEE_ROLES = new Set([
  "trustee",
  "ff_trustee",
  "pma_trustee",
  "admin",
  "administrator",
  "shop_manager",
]);

// Hard-coded trustee allowlist mirrors the server-side allowlist so that a
// hostile email like `dr.blake@example.com` cannot grant itself trustee
// access via substring matching. Server-side `requireRole` is the source of
// truth — this list only controls which UI chrome renders.
const TRUSTEE_EMAILS = new Set([
  "blake@forgottenformula.com",
]);

export function isTrusteeUser(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  const email = (user.email || "").toLowerCase().trim();
  if (email && TRUSTEE_EMAILS.has(email)) return true;
  const roles = Array.isArray(user.wpRoles) ? user.wpRoles : [];
  return roles.some((r) => TRUSTEE_ROLES.has(r));
}

export function useAuth() {
  const { data: user, isLoading } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/user"],
    queryFn: fetchUser,
    retry: false,
    staleTime: 1000 * 60 * 5,
  });

  return {
    user: user ?? null,
    isLoading,
    isAuthenticated: !isLoading && !!user,
    isTrustee: isTrusteeUser(user ?? null),
  };
}
