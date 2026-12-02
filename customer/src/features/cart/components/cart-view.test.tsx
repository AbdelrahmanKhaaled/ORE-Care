import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Cart } from "@/types/cart";

const router = { push: vi.fn(), replace: vi.fn() };
let pathname = "/cart";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }));

const cartService = {
  getCart: vi.fn(),
  addCartItem: vi.fn(),
  updateCartItem: vi.fn(),
  removeCartItem: vi.fn(),
  clearCart: vi.fn(),
};
vi.mock("@/services/cart.service", () => cartService);

const { CartView } = await import("@/features/cart/components/cart-view");
const { CartIndicator } = await import("@/components/layout/cart-indicator");
const { BottomNav } = await import("@/components/layout/bottom-nav");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderCart() {
  return renderWithClient(
    <>
      <CartIndicator />
      <BottomNav />
      <main>
        <CartView />
      </main>
    </>,
  );
}

const main = () => within(screen.getByRole("main"));
const line = (name: string) => main().getByRole("article", { name });
const summary = () => within(screen.getByRole("region", { name: "Order summary" }));
const checkoutButton = () => summary().getByRole("button", { name: /Proceed to checkout/ });
const headerBadge = (count: number) => screen.getAllByRole("link", { name: `Cart, ${count} item${count === 1 ? "" : "s"}` });

beforeEach(() => {
  pathname = "/cart";
  router.push.mockReset();
  Object.values(cartService).forEach((fn) => fn.mockReset());
  cartService.getCart.mockResolvedValue(cartOf([cartItem(), serum()]));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("CartView loading, empty and errors", () => {
  it("shows a skeleton while the cart loads", async () => {
    const pending = deferred<Cart>();
    cartService.getCart.mockReturnValue(pending.promise);
    renderCart();
    expect(screen.getByRole("status", { name: "Loading your cart" })).toBeTruthy();
    pending.resolve(cartOf([cartItem()]));
    expect(await main().findByRole("heading", { level: 1, name: "My cart" })).toBeTruthy();
  });

  it("shows the empty state with a way back to shopping", async () => {
    cartService.getCart.mockResolvedValue(cartOf([]));
    renderCart();
    expect(await main().findByRole("heading", { name: "Your cart is waiting for beauty picks" })).toBeTruthy();
    expect(main().getByRole("link", { name: "Explore products" }).getAttribute("href")).toBe("/categories");
    expect(main().queryByRole("button", { name: /Proceed to checkout/ })).toBeNull();
  });

  it("offers a retry when the cart fails to load", async () => {
    cartService.getCart.mockRejectedValueOnce(new ApiError("Server error", 500));
    renderCart();
    expect(await main().findByRole("heading", { name: "Your cart didn't load" })).toBeTruthy();
    cartService.getCart.mockResolvedValue(cartOf([cartItem()]));
    fireEvent.click(main().getByRole("button", { name: "Try again" }));
    expect(await main().findByRole("heading", { level: 1, name: "My cart" })).toBeTruthy();
  });
});

describe("CartView populated cart", () => {
  it("lists each line with brand, size, SKU, prices, quantity and subtotal, plus the summary", async () => {
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    const scoped = within(cleanser);
    expect(scoped.getByText("CeraVe")).toBeTruthy();
    expect(scoped.getByText("236 ml")).toBeTruthy();
    expect(scoped.getByText("CRV-HYD-236")).toBeTruthy();
    expect(scoped.getByRole("link", { name: "Hydrating Cleanser" }).getAttribute("href")).toBe("/products/hydrating-cleanser");
    expect(scoped.getByText("480 SAR")).toBeTruthy();
    expect(scoped.getByText("860 SAR")).toBeTruthy();
    expect((scoped.getByLabelText("Quantity of Hydrating Cleanser, 236 ml") as HTMLInputElement).value).toBe("2");
    expect(scoped.getByRole("button", { name: "Remove Hydrating Cleanser, 236 ml from cart" })).toBeTruthy();

    expect(main().getByText("3 items in your bag")).toBeTruthy();
    expect(summary().getByText("Subtotal (3 items)")).toBeTruthy();
    expect(summary().getAllByText("1,210 SAR")).toHaveLength(2);
    expect(summary().getByText("You save")).toBeTruthy();
    expect(summary().getByText("100 SAR")).toBeTruthy();
    expect(summary().getByText("Calculated at checkout")).toBeTruthy();
    expect(summary().getByRole("link", { name: "Continue shopping" }).getAttribute("href")).toBe("/categories");
    expect(headerBadge(3)).toHaveLength(2);
  });

  it("renders a product line (productId) without a brand, SKU or size", async () => {
    const plain = cartItem({ productId: "prod-9", brand: null, sku: null, sizeValue: null, sizeUnit: null });
    cartService.getCart.mockResolvedValue(cartOf([plain]));
    renderCart();

    const scoped = within(await main().findByRole("article", { name: "Hydrating Cleanser" }));
    expect(scoped.queryByText("CeraVe")).toBeNull();
    expect(scoped.queryByText(/SKU/)).toBeNull();
    expect(scoped.queryByText("ml", { exact: false })).toBeNull();
    expect((scoped.getByLabelText("Quantity of Hydrating Cleanser") as HTMLInputElement).value).toBe("2");
    expect(scoped.getByRole("button", { name: "Remove Hydrating Cleanser from cart" })).toBeTruthy();
    expect(checkoutButton()).toBeTruthy();
  });

  it("updates the quantity on the server and refreshes totals and badges", async () => {
    const pending = deferred<Cart>();
    cartService.updateCartItem.mockReturnValue(pending.promise);
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });

    fireEvent.click(within(cleanser).getByRole("button", { name: "Increase quantity of Hydrating Cleanser, 236 ml" }));
    await waitFor(() => expect(cartService.updateCartItem).toHaveBeenCalledWith("item-1", 3));
    expect((within(cleanser).getByLabelText("Quantity of Hydrating Cleanser, 236 ml") as HTMLInputElement).value).toBe("3");
    expect(within(cleanser).getByText("Updating quantity")).toBeTruthy();
    expect(checkoutButton().getAttribute("aria-disabled")).toBe("true");

    pending.resolve(cartOf([cartItem({ quantity: 3 }), serum()]));
    await waitFor(() => expect(headerBadge(4)).toHaveLength(2));
    expect(within(cleanser).getByText("1,290 SAR")).toBeTruthy();
    expect(summary().getAllByText("1,640 SAR")).toHaveLength(2);
  });

  it("sends one request at a time and coalesces rapid clicks into the latest value", async () => {
    const first = deferred<Cart>();
    cartService.updateCartItem.mockReturnValueOnce(first.promise).mockResolvedValueOnce(cartOf([cartItem({ quantity: 5 }), serum()]));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    const increase = within(cleanser).getByRole("button", { name: "Increase quantity of Hydrating Cleanser, 236 ml" });

    fireEvent.click(increase);
    fireEvent.click(increase);
    fireEvent.click(increase);
    await waitFor(() => expect(cartService.updateCartItem).toHaveBeenCalledTimes(1));
    expect(cartService.updateCartItem).toHaveBeenCalledWith("item-1", 3);
    expect((within(cleanser).getByLabelText(/Quantity of/) as HTMLInputElement).value).toBe("5");

    first.resolve(cartOf([cartItem({ quantity: 3 }), serum()]));
    await waitFor(() => expect(cartService.updateCartItem).toHaveBeenCalledTimes(2));
    expect(cartService.updateCartItem).toHaveBeenLastCalledWith("item-1", 5);
    await waitFor(() => expect(headerBadge(6)).toHaveLength(2));
  });

  it("keeps quantities within 1 and the available stock", async () => {
    cartService.getCart.mockResolvedValue(cartOf([cartItem({ quantity: 1, availableQuantity: 1 })]));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    const scoped = within(cleanser);
    expect(scoped.getByRole("button", { name: /Decrease quantity/ }).hasAttribute("disabled")).toBe(true);
    expect(scoped.getByRole("button", { name: /Increase quantity/ }).hasAttribute("disabled")).toBe(true);

    const input = scoped.getByLabelText("Quantity of Hydrating Cleanser, 236 ml");
    fireEvent.change(input, { target: { value: "8" } });
    fireEvent.blur(input);
    expect(scoped.getByText("Only 1 available")).toBeTruthy();
    expect(cartService.updateCartItem).not.toHaveBeenCalled();
  });

  it("explains a stock rejection, refetches the cart and restores the server quantity", async () => {
    cartService.updateCartItem.mockRejectedValue(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 2, requested: 3 }));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    expect(cartService.getCart).toHaveBeenCalledTimes(1);

    fireEvent.click(within(cleanser).getByRole("button", { name: /Increase quantity/ }));
    expect(await within(cleanser).findByRole("alert")).toBeTruthy();
    expect(within(cleanser).getByRole("alert").textContent).toBe("Only 2 available right now. Your cart has been refreshed.");
    await waitFor(() => expect(cartService.getCart).toHaveBeenCalledTimes(2));
    expect((within(cleanser).getByLabelText(/Quantity of/) as HTMLInputElement).value).toBe("2");
  });

  it("explains the per-line limit", async () => {
    cartService.getCart.mockResolvedValue(cartOf([cartItem({ quantity: 98, availableQuantity: 99 })]));
    cartService.updateCartItem.mockRejectedValue(new ApiError("Quantity per item cannot exceed 99", 400, "BAD_REQUEST"));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    fireEvent.click(within(cleanser).getByRole("button", { name: /Increase quantity/ }));
    expect((await within(cleanser).findByRole("alert")).textContent).toBe("You can order up to 99 of one item.");
  });
});

describe("CartView remove and clear", () => {
  it("removes a line optimistically and updates the badges", async () => {
    const pending = deferred<Cart>();
    cartService.removeCartItem.mockReturnValue(pending.promise);
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });

    fireEvent.click(within(cleanser).getByRole("button", { name: "Remove Hydrating Cleanser, 236 ml from cart" }));
    await waitFor(() => expect(cartService.removeCartItem).toHaveBeenCalledWith("item-1"));
    await waitFor(() => expect(main().queryByRole("article", { name: "Hydrating Cleanser" })).toBeNull());
    expect(headerBadge(1)).toHaveLength(2);

    pending.resolve(cartOf([serum()]));
    expect(await screen.findByText("Hydrating Cleanser (236 ml) was removed from your cart.")).toBeTruthy();
    expect(line("Niacinamide Serum")).toBeTruthy();
  });

  it("restores a line when removal fails", async () => {
    cartService.removeCartItem.mockRejectedValue(new ApiError("Server error", 500));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    fireEvent.click(within(cleanser).getByRole("button", { name: /Remove Hydrating Cleanser/ }));
    expect(await main().findByRole("article", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(await screen.findByText("Server error")).toBeTruthy();
    expect(headerBadge(3)).toHaveLength(2);
  });

  it("asks before clearing, can be cancelled, then empties the cart", async () => {
    cartService.clearCart.mockResolvedValue(cartOf([]));
    renderCart();
    await main().findByRole("article", { name: "Hydrating Cleanser" });

    fireEvent.click(main().getByRole("button", { name: "Clear cart" }));
    const question = main().getByRole("group", { name: "Remove all 2 items from your cart?" });
    expect(document.activeElement).toBe(within(question).getByRole("button", { name: "Keep items" }));
    fireEvent.click(within(question).getByRole("button", { name: "Keep items" }));
    expect(main().queryByRole("group")).toBeNull();
    expect(cartService.clearCart).not.toHaveBeenCalled();

    fireEvent.click(main().getByRole("button", { name: "Clear cart" }));
    fireEvent.click(within(main().getByRole("group")).getByRole("button", { name: "Clear cart" }));
    expect(await main().findByRole("heading", { name: "Your cart is waiting for beauty picks" })).toBeTruthy();
    expect(cartService.clearCart).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByRole("link", { name: /^Cart, / }).map((link) => link.getAttribute("aria-label"))).toEqual([
      "Cart, 0 items",
      "Cart, 0 items",
    ]);
  });

  it("restores the cart when clearing fails", async () => {
    cartService.clearCart.mockRejectedValue(new ApiError("Server error", 500));
    renderCart();
    await main().findByRole("article", { name: "Hydrating Cleanser" });
    fireEvent.click(main().getByRole("button", { name: "Clear cart" }));
    fireEvent.click(within(main().getByRole("group")).getByRole("button", { name: "Clear cart" }));
    expect(await main().findByRole("article", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(headerBadge(3)).toHaveLength(2);
  });
});

describe("CartView unavailable items and checkout", () => {
  it("flags unavailable lines and blocks checkout", async () => {
    cartService.getCart.mockResolvedValue(
      cartOf([
        cartItem({ isAvailable: false, unavailableReason: "INSUFFICIENT_STOCK", availableQuantity: 1 }),
        serum({ isAvailable: false, unavailableReason: "PRODUCT_UNAVAILABLE", availableQuantity: 0 }),
      ]),
    );
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    expect(main().getByText("Some items need your attention")).toBeTruthy();
    expect(within(cleanser).getByText("Only 1 is left in stock. Lower the quantity to continue.")).toBeTruthy();
    expect(within(line("Niacinamide Serum")).getByText("This product is no longer available. Remove it to continue.")).toBeTruthy();
    expect((within(line("Niacinamide Serum")).getByLabelText(/Quantity of/) as HTMLInputElement).disabled).toBe(true);

    expect(checkoutButton().hasAttribute("disabled")).toBe(true);
    expect(summary().getByText("2 items need your attention before checkout.")).toBeTruthy();
    fireEvent.click(checkoutButton());
    expect(router.push).not.toHaveBeenCalled();
  });

  it("lowers an over-stock line to what is left", async () => {
    cartService.getCart.mockResolvedValue(
      cartOf([cartItem({ quantity: 4, isAvailable: false, unavailableReason: "INSUFFICIENT_STOCK", availableQuantity: 2 })]),
    );
    cartService.updateCartItem.mockResolvedValue(cartOf([cartItem({ quantity: 2, availableQuantity: 2 })]));
    renderCart();
    const cleanser = await main().findByRole("article", { name: "Hydrating Cleanser" });
    fireEvent.click(within(cleanser).getByRole("button", { name: "Update to 2" }));
    await waitFor(() => expect(cartService.updateCartItem).toHaveBeenCalledWith("item-1", 2));
    await waitFor(() => expect(checkoutButton().hasAttribute("disabled")).toBe(false));
    expect(main().queryByText("Some items need your attention")).toBeNull();
  });

  it("re-validates the cart on the server, then goes to checkout", async () => {
    renderCart();
    await main().findByRole("article", { name: "Hydrating Cleanser" });
    fireEvent.click(checkoutButton());
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/checkout"));
    expect(cartService.getCart).toHaveBeenCalledTimes(2);
  });

  it("stays on the cart when stock changed in another session", async () => {
    renderCart();
    await main().findByRole("article", { name: "Hydrating Cleanser" });
    cartService.getCart.mockResolvedValue(
      cartOf([cartItem({ isAvailable: false, unavailableReason: "OUT_OF_STOCK", availableQuantity: 0 }), serum()]),
    );
    fireEvent.click(checkoutButton());
    expect(await main().findByText("Some items changed since you opened your cart. Review the highlighted items before checkout.")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(within(line("Hydrating Cleanser")).getByText("This product has sold out. Remove it to continue.")).toBeTruthy();
    expect(checkoutButton().hasAttribute("disabled")).toBe(true);
  });
});

describe("cart badges", () => {
  it("marks the cart link as the current page in the header and bottom navigation", async () => {
    renderCart();
    await main().findByRole("article", { name: "Hydrating Cleanser" });
    for (const link of headerBadge(3)) {
      expect(link.getAttribute("href")).toBe("/cart");
      expect(link.getAttribute("aria-current")).toBe("page");
    }
  });

  it("hides the header badge from guests while the bottom navigation still links to the cart", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    pathname = "/";
    renderWithClient(
      <>
        <CartIndicator />
        <BottomNav />
      </>,
    );
    const links = screen.getAllByRole("link", { name: "Cart" });
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("/cart");
    expect(cartService.getCart).not.toHaveBeenCalled();
  });
});
