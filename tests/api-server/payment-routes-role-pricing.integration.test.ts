import { describe, it, expect } from "vitest";
import {
  buildRolePriceMap,
  resolveCheckoutPrice,
  resolveAppRoleForCheckout,
  isNonPurchasingRole,
  type RolePriceRow,
} from "../../artifacts/api-server/src/routes/payment-routes";
import type { AppRole } from "../../lib/shared/src/schema";

// Pin down the (user role × product × variation) -> charged price
// matrix for the Stripe checkout endpoint. We test the exact
// helpers the route uses, so any drift between this file and
// /api/payments/create-checkout-session is a real production drift.

const ROWS: RolePriceRow[] = [
  // Simple product carries every first-class tier
  { productId: "p-simple", variationId: null, role: "admin",             price: "10.00" },
  { productId: "p-simple", variationId: null, role: "shop_manager",      price: "15.00" },
  { productId: "p-simple", variationId: null, role: "doctor",            price: "60.00" },
  { productId: "p-simple", variationId: null, role: "healer",            price: "70.00" },
  { productId: "p-simple", variationId: null, role: "healer_wholesaler", price: "55.00" },
  { productId: "p-simple", variationId: null, role: "clinic",            price: "65.00" },
  { productId: "p-simple", variationId: null, role: "tricia",            price: "40.00" },
  { productId: "p-simple", variationId: null, role: "member",            price: "90.00" },

  // Variable product: parent + per-variation overrides
  { productId: "p-variable", variationId: null, role: "doctor",            price: "120.00" },
  { productId: "p-variable", variationId: "v-1", role: "doctor",            price: "115.00" },
  { productId: "p-variable", variationId: "v-1", role: "healer_wholesaler", price: "105.00" },

  // Members-only product
  { productId: "p-members", variationId: null, role: "member", price: "30.00" },
  { productId: "p-members", variationId: null, role: "doctor", price: "20.00" },
];

const MAP = buildRolePriceMap(ROWS);

function priceFor(role: AppRole, productId: string, retail: string, variationId: string | null = null) {
  return resolveCheckoutPrice({ productId, variationId, retailPrice: retail, role, rolePriceMap: MAP });
}

import { resolveWcOrderLinePrice } from "../../artifacts/api-server/src/routes/misc-routes";

// Field-name contract guard for /api/checkout/wc-create-order.
// The storefront cart now writes `wcVariationId`; the order
// builder must accept that name (and stay back-compat with
// `variationId`) — otherwise variation lines silently fall back
// to parent pricing. This is a string-level contract test against
// the route source, mirroring the cart-payload-contract test.
import { readFileSync as _rfs } from "node:fs";
import { join as _join } from "node:path";
describe("/api/checkout/wc-create-order — accepts wcVariationId", () => {
  it("reads wcVariationId from the cart payload", () => {
    const src = _rfs(_join(__dirname, "..", "..", "artifacts/api-server/src/routes/misc-routes.ts"), "utf8");
    expect(src).toMatch(/item\.wcVariationId\s*\?\?\s*item\.variationId/);
  });
});


describe("/api/checkout/wc-create-order helpers — variation > parent > retail precedence", () => {
  const PARENT_RP: any = { ff_doctor: { price: "120.00", visible: true } };
  const VAR_RP: any = { ff_doctor: { price: "115.00", visible: true } };
  const VAR_RP_NO_DOCTOR: any = { ff_healer: { price: "70.00", visible: true } };

  it("variation row wins when present", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: PARENT_RP, variationRolePricing: VAR_RP,
      parentFallbackPrice: 200, variationFallbackPrice: 200,
      role: "doctor", hasVariation: true,
    })).toBe(115);
  });

  it("falls back to parent row when variation row is missing for this role", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: PARENT_RP, variationRolePricing: VAR_RP_NO_DOCTOR,
      parentFallbackPrice: 200, variationFallbackPrice: 200,
      role: "doctor", hasVariation: true,
    })).toBe(120);
  });

  it("falls back to variation retail when neither variation nor parent row matches", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: PARENT_RP, variationRolePricing: VAR_RP,
      parentFallbackPrice: 200, variationFallbackPrice: 175,
      role: "tricia", hasVariation: true,
    })).toBe(175);
  });

  it("non-variable line uses parent row when present", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: PARENT_RP, variationFallbackPrice: null,
      parentFallbackPrice: 200, role: "doctor", hasVariation: false,
    })).toBe(120);
  });

  it("non-variable line falls back to retail when no parent row matches", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: PARENT_RP, variationFallbackPrice: null,
      parentFallbackPrice: 200, role: "tricia", hasVariation: false,
    })).toBe(200);
  });

  it("invisible role row is treated as missing (not as a free price)", () => {
    expect(resolveWcOrderLinePrice({
      parentRolePricing: { ff_doctor: { price: "120.00", visible: false } } as any,
      parentFallbackPrice: 200, variationFallbackPrice: null,
      role: "doctor", hasVariation: false,
    })).toBe(200);
  });
});

describe("/api/payments/create-checkout-session helpers — role × variation pricing", () => {
  describe("simple product first-class tier matrix (no retail*0.6/0.8 fallback)", () => {
    it.each([
      ["admin",             "10.00"],
      ["shop_manager",      "15.00"],
      ["doctor",            "60.00"],
      ["healer",            "70.00"],
      ["healer_wholesaler", "55.00"],
      ["clinic",            "65.00"],
      ["tricia",            "40.00"],
      ["member",            "90.00"],
    ] as const)("%s charges %s", (role, expected) => {
      expect(priceFor(role as AppRole, "p-simple", "100.00")).toBe(expected);
    });
  });

  describe("variable product: variation row wins over parent row", () => {
    it("doctor on v-1 charges variation override (115), not parent (120)", () => {
      expect(priceFor("doctor", "p-variable", "200.00", "v-1")).toBe("115.00");
    });
    it("healer_wholesaler on v-1 charges variation override (105)", () => {
      expect(priceFor("healer_wholesaler", "p-variable", "200.00", "v-1")).toBe("105.00");
    });
    it("doctor without variationId charges parent row (120)", () => {
      expect(priceFor("doctor", "p-variable", "200.00")).toBe("120.00");
    });
    it("variable product with NO matching role row falls back to retail (not retail*0.8)", () => {
      const charged = priceFor("tricia", "p-variable", "200.00", "v-1");
      expect(charged).toBe("200.00");
      expect(charged).not.toBe("160.00");
    });
    it("plain healer (no row) on v-1 falls back to retail, not retail*0.6", () => {
      const charged = priceFor("healer", "p-variable", "200.00", "v-1");
      expect(charged).toBe("200.00");
      expect(charged).not.toBe("120.00");
    });
  });

  describe("members-only product", () => {
    it("member tier wins", () => {
      expect(priceFor("member", "p-members", "50.00")).toBe("30.00");
    });
    it("doctor tier wins", () => {
      expect(priceFor("doctor", "p-members", "50.00")).toBe("20.00");
    });
    it("healer (no row) falls back to retail (no doctor*0.x discount)", () => {
      expect(priceFor("healer", "p-members", "50.00")).toBe("50.00");
    });
  });

  describe("info_member purchase guard", () => {
    it("blocks info_member by app role", () => {
      const { resolved, stored } = resolveAppRoleForCheckout({ role: "info_member", wpRoles: [] });
      expect(resolved).toBe("info_member");
      expect(isNonPurchasingRole(resolved, stored)).toBe(true);
    });
    it("blocks user whose wp_roles include info_member even if stored role is doctor", () => {
      const { resolved, stored } = resolveAppRoleForCheckout({ role: "doctor", wpRoles: ["info_member"] });
      expect(resolved).toBe("info_member");
      expect(isNonPurchasingRole(resolved, stored)).toBe(true);
    });
    it("does NOT block purchasing roles", () => {
      for (const role of ["doctor", "healer", "healer_wholesaler", "clinic", "tricia", "member"] as AppRole[]) {
        const { resolved, stored } = resolveAppRoleForCheckout({ role, wpRoles: [] });
        expect(isNonPurchasingRole(resolved, stored)).toBe(false);
      }
    });
  });

  describe("compound role resolution at checkout entry point", () => {
    it("ff_healer + wholesale_customer resolves to healer_wholesaler", () => {
      const { resolved } = resolveAppRoleForCheckout({ role: "healer", wpRoles: ["ff_healer", "wholesale_customer"] });
      expect(resolved).toBe("healer_wholesaler");
    });
    it("compound resolution charges the wholesaler tier on simple product", () => {
      const { resolved } = resolveAppRoleForCheckout({ role: "healer", wpRoles: ["ff_healer", "wholesale_customer"] });
      expect(priceFor(resolved, "p-simple", "100.00")).toBe("55.00");
    });
  });
});
