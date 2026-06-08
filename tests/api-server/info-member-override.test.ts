import { describe, it, expect } from "vitest";
import { mapWpRoleToAppRole } from "../../artifacts/api-server/src/services/wordpress-sync";
import { resolveAppRole, canPurchase } from "../../artifacts/ffpma/src/lib/role-utils";

// Acceptance: info_member is a hard no-purchase override. A WP user
// who carries info_only_member PLUS any commerce slug
// (wholesale_customer, ff_healer, ff_doctor, ff_clinic, tricia,
// healer+wholesale compound) must still resolve to info_member on
// BOTH the server resolver and the client mirror, so storefront
// price gates and server checkout guards can't be bypassed by a
// stale WP role attachment.

const MIXED: Array<[string[], string]> = [
  [["info_only_member", "wholesale_customer"],            "info_member"],
  [["info_only_member", "ff_healer"],                     "info_member"],
  [["info_only_member", "ff_doctor"],                     "info_member"],
  [["info_only_member", "ff_clinic"],                     "info_member"],
  [["info_only_member", "tricia"],                        "info_member"],
  [["info_only_member", "ff_healer", "wholesale_customer"], "info_member"],
  [["info_member",      "wholesale_customer"],            "info_member"],
  // Staff roles still beat info_member so back-office UIs work.
  [["administrator", "info_only_member"],                 "admin"],
  [["shop_manager",  "info_only_member"],                 "shop_manager"],
];

describe("info_member is a hard non-purchasing override (server)", () => {
  it.each(MIXED)("server map(%j) -> %s", (wp, expected) => {
    expect(mapWpRoleToAppRole(wp)).toBe(expected);
  });
});

describe("info_member is a hard non-purchasing override (client mirror)", () => {
  it.each(MIXED)("client resolve(%j) -> %s", (wp, expected) => {
    expect(resolveAppRole(wp)).toBe(expected);
  });
});

describe("canPurchase contract", () => {
  it("blocks info_member regardless of co-attached commerce slugs", () => {
    for (const [wp, expected] of MIXED) {
      if (expected === "info_member") {
        expect(canPurchase(resolveAppRole(wp))).toBe(false);
      }
    }
  });
});
