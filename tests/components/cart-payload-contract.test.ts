import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Contract test: every storefront cart-write site must persist
// wcProductId on the CartItem. The /api/payments/create-checkout-session
// endpoint resolves products by wcProductId, so an item written
// without it 400s at checkout. We tripped on this once already
// (architect round 5: products-full.tsx quickAddToCart was still
// writing only product.id), so lock it in here.

const ROOT = join(__dirname, "..", "..");
const CART_WRITE_SITES = [
  "artifacts/ffpma/src/pages/product-detail.tsx",
  "artifacts/ffpma/src/pages/products-full.tsx",
];

describe("storefront cart writes always carry wcProductId", () => {
  for (const rel of CART_WRITE_SITES) {
    it(`${rel} pushes wcProductId on every cart.push`, () => {
      const src = readFileSync(join(ROOT, rel), "utf8");
      const pushBlocks = [...src.matchAll(/cart\.push\(\{[\s\S]*?\}\)/g)].map(m => m[0]);
      expect(pushBlocks.length, `expected at least one cart.push() in ${rel}`).toBeGreaterThan(0);
      for (const block of pushBlocks) {
        expect(block, `cart.push in ${rel} missing wcProductId`).toMatch(/wcProductId\s*:/);
      }
    });
  }
});
