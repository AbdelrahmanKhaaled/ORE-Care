import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { wishlistItem } from "@/test/account-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Cart } from "@/types/cart";
import type { Wishlist, WishlistItem } from "@/types/wishlist";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/wishlist" }));

const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
vi.mock("sonner", () => ({ toast }));

const wishlistService = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlistService);

const cartService = { getCart: vi.fn(), addCartItem: vi.fn() };
vi.mock("@/services/cart.service", () => cartService);

const { WishlistView } = await import("@/features/wishlist/components/wishlist-view");
const { CartIndicator } = await import("@/components/layout/cart-indicator");
const { addToCartProblem, confirmedItems } = await import("@/features/wishlist/lib/wishlist");

function wishlistOf(items: WishlistItem[]): Wishlist {
  return { items, totalItems: items.length };
}

function cartWith(totalItems: number): Cart {
  const totalPrice = totalItems * 430;
  return { id: "cart-1", items: [], summary: { totalItems, totalPrice, couponDiscount: 0, total: totalPrice }, coupon: null };
}

const serum = wishlistItem({
  productId: "prod-2",
  name: "Niacinamide Serum",
  slug: "niacinamide-serum",
  brand: { id: "brand-2", name: "The Ordinary", slug: "the-ordinary" },
  sku: "TO-NIA-30",
  sizeValue: 30,
  price: 350,
  regularPrice: 350,
  compareAtPrice: null,
  ratingAvg: 0,
  ratingCount: 0,
  stockStatus: "LOW_STOCK",
  availableQuantity: 2,
});

let saved: Wishlist;

const cardFor = (name: string) => within(screen.getByRole("heading", { name }).closest("article") as HTMLElement);

function renderWishlist() {
  return renderWithClient(
    <>
      <CartIndicator />
      <WishlistView />
    </>,
  );
}

beforeEach(() => {
  [...Object.values(wishlistService), ...Object.values(cartService), ...Object.values(toast)].forEach((fn) => fn.mockReset());
  saved = wishlistOf([wishlistItem(), serum]);
  wishlistService.getWishlist.mockImplementation(async () => saved);
  cartService.getCart.mockResolvedValue(cartWith(1));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("WishlistView loading and states", () => {
  it("shows saved products with image, brand, price, compare-at price, discount and rating", async () => {
    renderWishlist();
    expect(screen.getByRole("heading", { level: 1, name: "My wishlist" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Loading your wishlist" })).toBeTruthy();

    await screen.findByRole("heading", { name: "Hydrating Cleanser" });
    const grid = within(screen.getByRole("list", { name: "Saved products" }));
    expect(grid.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText(/^2 saved products\./)).toBeTruthy();

    const cleanser = cardFor("Hydrating Cleanser");
    expect(cleanser.getByRole("img", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(cleanser.getByRole("link", { name: "CeraVe" }).getAttribute("href")).toBe("/brands/cerave");
    expect(cleanser.getByRole("link", { name: "Hydrating Cleanser" }).getAttribute("href")).toBe("/products/hydrating-cleanser");
    expect(cleanser.getByText("480 SAR")).toBeTruthy();
    expect(cleanser.getByText("10% OFF")).toBeTruthy();
    expect(cleanser.getByLabelText("Rated 4.8 out of 5 from 12 reviews")).toBeTruthy();
    expect(cleanser.getByRole("button", { name: "Remove Hydrating Cleanser from wishlist" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("shows an empty state that leads back to shopping", async () => {
    saved = wishlistOf([]);
    renderWishlist();
    expect(await screen.findByRole("heading", { level: 2, name: "Your wishlist is empty" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue shopping" }).getAttribute("href")).toBe("/categories");
  });

  it("offers a retry when the wishlist fails to load", async () => {
    wishlistService.getWishlist.mockRejectedValueOnce(new ApiError("down", 500));
    renderWishlist();
    expect(await screen.findByRole("heading", { name: "Your wishlist didn't load" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
  });

  it("never requests the wishlist for a guest", () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    renderWishlist();
    expect(wishlistService.getWishlist).not.toHaveBeenCalled();
  });
});

describe("WishlistView removal", () => {
  it("removes a product with the heart and announces it", async () => {
    wishlistService.removeFromWishlist.mockImplementation(async () => {
      saved = wishlistOf([serum]);
      return saved;
    });
    renderWishlist();
    await screen.findByRole("heading", { name: "Hydrating Cleanser" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Hydrating Cleanser from wishlist" }));

    await waitFor(() => expect(screen.queryByRole("heading", { name: "Hydrating Cleanser" })).toBeNull());
    expect(wishlistService.removeFromWishlist).toHaveBeenCalledWith("prod-1");
    expect(screen.getByText("Hydrating Cleanser removed from your wishlist.")).toBeTruthy();
    expect(screen.getByText(/^1 saved product\./)).toBeTruthy();
  });

  it("puts the product back and tells the customer when removal fails", async () => {
    wishlistService.removeFromWishlist.mockRejectedValue(new ApiError("down", 500));
    renderWishlist();
    await screen.findByRole("heading", { name: "Hydrating Cleanser" });
    fireEvent.click(screen.getByRole("button", { name: "Remove Hydrating Cleanser from wishlist" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(await screen.findByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
  });

  it("shows the empty state after the last product is removed", async () => {
    saved = wishlistOf([serum]);
    wishlistService.removeFromWishlist.mockImplementation(async () => {
      saved = wishlistOf([]);
      return saved;
    });
    renderWishlist();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Niacinamide Serum from wishlist" }));
    expect(await screen.findByRole("heading", { name: "Your wishlist is empty" })).toBeTruthy();
  });
});

describe("WishlistView add to cart", () => {
  it("adds the product in one tap by its id, sends one request and refreshes the cart badge", async () => {
    let resolve: (cart: Cart) => void = () => {};
    cartService.addCartItem.mockImplementation(() => new Promise<Cart>((done) => (resolve = done)));
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    const serumCard = cardFor("Niacinamide Serum");
    expect(serumCard.getByText("30 ml")).toBeTruthy();
    expect(serumCard.getByText("· Only 2 left")).toBeTruthy();
    expect(serumCard.queryByRole("combobox")).toBeNull();

    fireEvent.click(serumCard.getByRole("button", { name: "Add to cart: Niacinamide Serum" }));
    const adding = await serumCard.findByRole("button", { name: /Adding…/ });
    expect(adding.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(adding);
    expect(cartService.addCartItem).toHaveBeenCalledTimes(1);
    expect(cartService.addCartItem).toHaveBeenCalledWith({ productId: "prod-2", quantity: 1 });

    resolve(cartWith(4));
    expect(await serumCard.findByText("Added to cart · 4 items in your cart")).toBeTruthy();
    expect(await screen.findByText(/Your cart now has 4 items./)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("link", { name: /Cart, 4 items/ })).toBeTruthy());
    expect(toast.success).toHaveBeenCalledWith("Added to your cart", { description: "Niacinamide Serum" });
  });

  it("shows the ERP sale price with the regular price struck through", async () => {
    saved = wishlistOf([{ ...serum, price: 300, regularPrice: 350, salePrice: 300, compareAtPrice: null, onSale: true }]);
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    const card = cardFor("Niacinamide Serum");
    expect(card.getByText("300 SAR")).toBeTruthy();
    expect(card.getByText("350 SAR").className).toContain("line-through");
  });

  it("renders a saved product without a brand", async () => {
    saved = wishlistOf([{ ...serum, brand: null }]);
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    expect(cardFor("Niacinamide Serum").queryByRole("link", { name: "The Ordinary" })).toBeNull();
  });

  it("blocks products with nothing in stock", async () => {
    saved = wishlistOf([{ ...serum, availability: "OUT_OF_STOCK", stockStatus: "OUT_OF_STOCK", inStock: false, availableQuantity: 0 }]);
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    const button = cardFor("Niacinamide Serum").getByRole("button", { name: "Out of stock: Niacinamide Serum" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(cartService.addCartItem).not.toHaveBeenCalled();
  });

  it("explains a product that is no longer sold", async () => {
    saved = wishlistOf([{ ...serum, availability: "UNAVAILABLE", inStock: false, availableQuantity: 0 }]);
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    const card = cardFor("Niacinamide Serum");
    expect(card.getByText("No longer available")).toBeTruthy();
    expect(card.queryByRole("button", { name: /Add to cart/ })).toBeNull();
  });

  it("shows the stock left and reloads the wishlist when the cart refuses the quantity", async () => {
    cartService.addCartItem.mockRejectedValue(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 1, requested: 3 }));
    renderWishlist();
    await screen.findByRole("heading", { name: "Niacinamide Serum" });
    const calls = wishlistService.getWishlist.mock.calls.length;
    fireEvent.click(cardFor("Niacinamide Serum").getByRole("button", { name: "Add to cart: Niacinamide Serum" }));

    expect(
      await cardFor("Niacinamide Serum").findByText("Only 1 of this product are in stock, including any already in your cart."),
    ).toBeTruthy();
    await waitFor(() => expect(wishlistService.getWishlist.mock.calls.length).toBeGreaterThan(calls));
  });
});

describe("wishlist helpers", () => {
  it("hides optimistic rows that have no product details yet", () => {
    const placeholder = { productId: "prod-9" } as WishlistItem;
    expect(confirmedItems([placeholder, serum])).toEqual([serum]);
  });

  it("maps add-to-cart failures to customer messages", () => {
    expect(addToCartProblem(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 0, requested: 1 }))).toEqual({
      message: "This product has just sold out.",
      refresh: true,
    });
    expect(addToCartProblem(new ApiError("Product is not available", 404, "NOT_FOUND"))).toEqual({
      message: "This product is no longer available.",
      refresh: true,
    });
    expect(addToCartProblem(new ApiError("offline", 0)).refresh).toBe(false);
  });
});
