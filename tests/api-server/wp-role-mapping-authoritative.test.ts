import { describe, it, expect, vi, beforeEach } from "vitest";

// Regression test: resolveAppRoleFromWpRoles must NEVER let a stale
// row in wp_role_mappings downcast a first-class role. The in-code
// resolver wins for every first-class role; DB mappings only fill
// in unknown WP slugs that would otherwise fall back to "member".

const fakeMappings = [
  // Adversarial mappings: every one of these would be a regression
  // if it ever clobbered the in-code first-class result.
  { wpRoleSlug: "administrator",   appRole: "member",  priority: 100 },
  { wpRoleSlug: "shop_manager",    appRole: "member",  priority: 100 },
  { wpRoleSlug: "tricia",          appRole: "member",  priority: 100 },
  { wpRoleSlug: "ff_doctor",       appRole: "member",  priority: 100 },
  { wpRoleSlug: "ff_healer",       appRole: "member",  priority: 100 },
  { wpRoleSlug: "wholesale_customer", appRole: "clinic", priority: 100 },
  { wpRoleSlug: "ff_clinic",       appRole: "member",  priority: 100 },
  { wpRoleSlug: "info_only_member", appRole: "member", priority: 100 },
  // A legitimate "upgrade unknown slug" mapping that SHOULD apply.
  { wpRoleSlug: "vip_partner",     appRole: "doctor",  priority: 100 },
];

vi.mock("../../artifacts/api-server/src/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        orderBy: async () => fakeMappings,
        then: (resolve: any) => Promise.resolve(fakeMappings).then(resolve),
      }),
    }),
  },
  pool: { on: vi.fn(), query: vi.fn(), end: vi.fn() },
  instrumentedQuery: vi.fn(),
}));

const { resolveAppRoleFromWpRoles, mapWpRoleToAppRole } = await import(
  "../../artifacts/api-server/src/services/wordpress-sync"
);

beforeEach(() => vi.clearAllMocks());

describe("resolveAppRoleFromWpRoles — first-class roles are authoritative over DB mappings", () => {
  it.each([
    [["administrator"],                       "admin"],
    [["shop_manager"],                        "shop_manager"],
    [["tricia"],                              "tricia"],
    [["ff_doctor"],                           "doctor"],
    [["ff_healer"],                           "healer"],
    [["ff_healer", "wholesale_customer"],     "healer_wholesaler"],
    [["ff_clinic"],                           "clinic"],
    [["wholesale_customer"],                  "clinic"],
    [["info_only_member"],                    "info_member"],
    [["info_member"],                         "info_member"],
    [["customer"],                            "member"],
  ])("wpRoles %j -> %s (DB mapping cannot downcast)", async (wpRoles, expected) => {
    expect(mapWpRoleToAppRole(wpRoles as string[])).toBe(expected);
    await expect(resolveAppRoleFromWpRoles(wpRoles as string[])).resolves.toBe(expected);
  });

  it("DB mapping CAN upgrade a totally unknown WP slug above the 'member' default", async () => {
    expect(mapWpRoleToAppRole(["vip_partner"])).toBe("member");
    await expect(resolveAppRoleFromWpRoles(["vip_partner"])).resolves.toBe("doctor");
  });

  it("compound healer + wholesale_customer is NOT downcast to plain clinic by the wholesale_customer mapping", async () => {
    await expect(
      resolveAppRoleFromWpRoles(["ff_healer", "wholesale_customer"]),
    ).resolves.toBe("healer_wholesaler");
  });
});
