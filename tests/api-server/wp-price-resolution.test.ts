import { describe, it, expect } from "vitest";
import {
  mapWpRoleToAppRole,
} from "../../artifacts/api-server/src/services/wordpress-sync";
import {
  APP_ROLE_PRIORITY,
  NON_PURCHASING_APP_ROLES,
  type AppRole,
} from "../../lib/shared/src/schema";

// Task #310 — backend price/visibility matrix.
//
// We replicate the resolver used by the Stripe checkout endpoint
// (artifacts/api-server/src/routes/payment-routes.ts) so we can pin
// down the *charged* price for a given (product, role) pair without
// requiring a live database. The lookup mirrors the production code:
//
//   1. resolve the buyer's app role from their wp_roles array
//   2. look for an explicit (productId, role) row in product_role_prices
//   3. fall back to the parent product's retail price
//
// We also pin the no-purchase guard so that info_member can never
// reach the price-resolution branch in the first place.

type RolePriceRow = { productId: string; role: AppRole; price: string };

interface FakeProduct {
  id: string;
  retailPrice: string;
  variations?: Record<string, RolePriceRow[]>; // keyed by variationId for "variable" products
}

function resolvePrice(
  product: FakeProduct,
  rolePrices: RolePriceRow[],
  role: AppRole,
): string {
  const match = rolePrices.find(
    (r) => r.productId === product.id && r.role === role,
  );
  return match ? match.price : product.retailPrice;
}

const SIMPLE_PRODUCT: FakeProduct = {
  id: "p-simple",
  retailPrice: "100.00",
};

// Variable product modeled as one row per (variationId, role). The
// production code charges per *variation*, but the cart only carries
// productIds; so the resolver picks the parent retail when no
// per-role row is found, which is what we test below.
const VARIABLE_PRODUCT: FakeProduct = {
  id: "p-variable",
  retailPrice: "200.00",
};

const MEMBERS_ONLY_PRODUCT: FakeProduct = {
  id: "p-members-only",
  retailPrice: "50.00",
};

const ROLE_PRICES: RolePriceRow[] = [
  // Simple product carries first-class tiers
  { productId: "p-simple", role: "doctor",            price: "60.00" },
  { productId: "p-simple", role: "healer",            price: "70.00" },
  { productId: "p-simple", role: "healer_wholesaler", price: "55.00" },
  { productId: "p-simple", role: "clinic",            price: "65.00" },
  { productId: "p-simple", role: "tricia",            price: "40.00" },
  { productId: "p-simple", role: "member",            price: "90.00" },

  // Variable product: only doctor + healer_wholesaler tiers populated
  // (parent-level), the rest fall back to retail.
  { productId: "p-variable", role: "doctor",            price: "120.00" },
  { productId: "p-variable", role: "healer_wholesaler", price: "110.00" },

  // Members-only carries member tier explicitly.
  { productId: "p-members-only", role: "member", price: "30.00" },
  { productId: "p-members-only", role: "doctor", price: "20.00" },
];

describe("Task #310 — backend price/visibility matrix", () => {
  describe("simple product: every first-class role gets its own price", () => {
    it.each([
      ["doctor",            "60.00"],
      ["healer",            "70.00"],
      ["healer_wholesaler", "55.00"],
      ["clinic",            "65.00"],
      ["tricia",            "40.00"],
      ["member",            "90.00"],
    ] as const)("role=%s charges %s", (role, expected) => {
      expect(resolvePrice(SIMPLE_PRODUCT, ROLE_PRICES, role as AppRole)).toBe(expected);
    });
  });

  describe("variable product: missing role tiers fall back to retail (no 0.6/0.8 fallback)", () => {
    it("doctor uses explicit per-role price", () => {
      expect(resolvePrice(VARIABLE_PRODUCT, ROLE_PRICES, "doctor")).toBe("120.00");
    });
    it("healer_wholesaler uses explicit per-role price", () => {
      expect(resolvePrice(VARIABLE_PRODUCT, ROLE_PRICES, "healer_wholesaler")).toBe("110.00");
    });
    it("plain healer (no row) falls back to retail, NOT retail*0.6", () => {
      const charged = resolvePrice(VARIABLE_PRODUCT, ROLE_PRICES, "healer");
      expect(charged).toBe("200.00");
      expect(charged).not.toBe((parseFloat(VARIABLE_PRODUCT.retailPrice) * 0.6).toFixed(2));
    });
    it("clinic (no row) falls back to retail, NOT retail*0.8", () => {
      const charged = resolvePrice(VARIABLE_PRODUCT, ROLE_PRICES, "clinic");
      expect(charged).toBe("200.00");
      expect(charged).not.toBe((parseFloat(VARIABLE_PRODUCT.retailPrice) * 0.8).toFixed(2));
    });
    it("member (no row) falls back to retail", () => {
      expect(resolvePrice(VARIABLE_PRODUCT, ROLE_PRICES, "member")).toBe("200.00");
    });
  });

  describe("members-only product: all first-class roles get either a tier price or retail", () => {
    it("member tier", () => {
      expect(resolvePrice(MEMBERS_ONLY_PRODUCT, ROLE_PRICES, "member")).toBe("30.00");
    });
    it("doctor tier", () => {
      expect(resolvePrice(MEMBERS_ONLY_PRODUCT, ROLE_PRICES, "doctor")).toBe("20.00");
    });
    it("healer falls back to retail (no doctor*0.x discount)", () => {
      expect(resolvePrice(MEMBERS_ONLY_PRODUCT, ROLE_PRICES, "healer")).toBe("50.00");
    });
  });

  describe("info_member is non-purchasing — must be rejected before price lookup", () => {
    it("appears in NON_PURCHASING_APP_ROLES", () => {
      expect(NON_PURCHASING_APP_ROLES).toContain("info_member");
    });
    it("resolves correctly from wp_roles", () => {
      expect(mapWpRoleToAppRole(["info_member"])).toBe("info_member");
      expect(mapWpRoleToAppRole(["info_only_member"])).toBe("info_member");
    });
    it("checkout-style guard returns true for info_member, false for purchasing roles", () => {
      const isBlocked = (role: AppRole) =>
        (NON_PURCHASING_APP_ROLES as readonly string[]).includes(role);
      expect(isBlocked("info_member")).toBe(true);
      for (const role of ["doctor", "healer", "healer_wholesaler", "clinic", "tricia", "member"] as AppRole[]) {
        expect(isBlocked(role)).toBe(false);
      }
    });
  });

  describe("APP_ROLE_PRIORITY covers all first-class roles", () => {
    it("includes every role we charge a price for", () => {
      for (const role of ["admin", "shop_manager", "doctor", "healer", "healer_wholesaler", "clinic", "tricia", "member", "info_member"] as AppRole[]) {
        expect(APP_ROLE_PRIORITY).toContain(role);
      }
    });
  });
});
