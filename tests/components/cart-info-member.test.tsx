import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";

// UI smoke for Task #310: an info_member viewing the cart must NOT
// see prices, subtotal, or any "Proceed to Checkout" button. The
// server enforces the same rule, but this catches storefront drift.

vi.mock("@tanstack/react-query", () => ({
  useQuery: vi.fn(() => ({ data: undefined, isLoading: false })),
  useMutation: vi.fn(() => ({ mutate: vi.fn(), isPending: false })),
  useQueryClient: vi.fn(() => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  })),
  QueryClient: vi.fn(),
  QueryClientProvider: ({ children }: any) =>
    React.createElement(React.Fragment, null, children),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/cart", vi.fn()],
  Link: ({ href, children, className }: any) =>
    React.createElement("a", { href, className }, children),
}));

const mockUseAuth = vi.fn();
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

beforeEach(() => {
  // Pre-seed a non-empty cart so the empty-cart short-circuit
  // doesn't hide the price gate.
  localStorage.setItem(
    "ff-cart",
    JSON.stringify([
      {
        productId: "p-1",
        wcProductId: 12345,
        wcVariationId: null,
        name: "Test Tincture",
        price: "42.50",
        quantity: 2,
      },
    ]),
  );
});

describe("Cart — info_member visibility gate", () => {
  it("hides prices, subtotal, and checkout button for info_member", async () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u1", wpRoles: ["info_member"] },
      isAuthenticated: true,
      isLoading: false,
      logout: vi.fn(),
      isLoggingOut: false,
    });

    const { default: CartPage } = await import("../../artifacts/ffpma/src/pages/cart");
    render(React.createElement(CartPage));

    // Per-line "$42.50 each" must NOT appear.
    expect(screen.queryByText(/\$42\.50 each/)).toBeNull();

    // Hidden-price label IS rendered for the line item.
    expect(screen.getByTestId("text-cart-no-price-p-1")).toBeTruthy();

    // No proceed-to-checkout button.
    expect(screen.queryByTestId("button-proceed-checkout")).toBeNull();

    // Read-only alert for info members.
    expect(screen.getByTestId("alert-info-member-no-purchase")).toBeTruthy();
  });

  it("shows prices and checkout button for a regular member", async () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u2", wpRoles: ["customer"] },
      isAuthenticated: true,
      isLoading: false,
      logout: vi.fn(),
      isLoggingOut: false,
    });

    vi.resetModules();
    const { default: CartPage } = await import("../../artifacts/ffpma/src/pages/cart");
    render(React.createElement(CartPage));

    expect(screen.getAllByText(/\$42\.50 each/).length).toBeGreaterThan(0);
    expect(screen.getByTestId("button-proceed-checkout")).toBeTruthy();
    expect(screen.queryByTestId("alert-info-member-no-purchase")).toBeNull();
  });
});
