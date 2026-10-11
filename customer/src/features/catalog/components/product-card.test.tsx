import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { product } from "@/test/catalog-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/categories/serums" }));

const wishlist = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlist);

const { ProductCard } = await import("@/features/catalog/components/product-card");

beforeEach(() => {
  router.push.mockReset();
  Object.values(wishlist).forEach((fn) => fn.mockReset());
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
});

afterEach(cleanup);

describe("ProductCard", () => {
  it("shows image, brand, name, rating, price, compare-at price and badges", () => {
    renderWithClient(<ProductCard product={product({ isFeatured: true, hasMultipleVariants: true })} />);

    expect(screen.getByRole("img", { name: "Hydrating Cleanser" }).getAttribute("src")).toBe("https://cdn.test/cleanser.jpg");
    expect(screen.getByRole("link", { name: "CeraVe" }).getAttribute("href")).toBe("/brands/cerave");
    expect(screen.getByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Hydrating Cleanser" }).getAttribute("href")).toBe("/products/hydrating-cleanser");
    expect(screen.getByLabelText("Rated 4.8 out of 5 from 12 reviews")).toBeTruthy();
    expect(screen.getByText("430 SAR")).toBeTruthy();
    expect(screen.getByText("480 SAR")).toBeTruthy();
    expect(screen.getByText("From")).toBeTruthy();
    expect(screen.getByText("10% OFF")).toBeTruthy();
    expect(screen.getByText("Featured")).toBeTruthy();
  });

  it("hides deal and featured badges when they don't apply and handles a product without reviews or image", () => {
    renderWithClient(<ProductCard product={product({ compareAtPrice: null, ratingCount: 0, primaryImage: null })} />);

    expect(screen.queryByText(/% OFF/)).toBeNull();
    expect(screen.queryByText("Featured")).toBeNull();
    expect(screen.getByText("No reviews yet")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Hydrating Cleanser" }).tagName).toBe("SPAN");
  });

  it("falls back to a placeholder when the image URL is broken", () => {
    renderWithClient(<ProductCard product={product()} />);
    fireEvent.error(screen.getByRole("img", { name: "Hydrating Cleanser" }));
    expect(screen.getByRole("img", { name: "Hydrating Cleanser" }).tagName).toBe("SPAN");
  });

  it("sends guests to sign in from the wishlist heart and brings them back", () => {
    renderWithClient(<ProductCard product={product()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save Hydrating Cleanser to wishlist" }));
    expect(router.push).toHaveBeenCalledWith("/login?next=%2Fcategories%2Fserums");
    expect(wishlist.addToWishlist).not.toHaveBeenCalled();
  });

  it("toggles the wishlist for a signed-in customer", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    wishlist.getWishlist.mockResolvedValue({ items: [], totalItems: 0 });
    wishlist.addToWishlist.mockResolvedValue({
      items: [{ productId: "prod-1", name: "Hydrating Cleanser", slug: "hydrating-cleanser" }],
      totalItems: 1,
    });

    renderWithClient(<ProductCard product={product()} />);
    await waitFor(() => expect(wishlist.getWishlist).toHaveBeenCalled());
    const heart = await screen.findByRole("button", { name: "Save Hydrating Cleanser to wishlist" });
    await waitFor(() => expect(heart.getAttribute("aria-pressed")).toBe("false"));

    fireEvent.click(heart);
    expect(await screen.findByRole("button", { name: "Remove Hydrating Cleanser from wishlist" })).toBeTruthy();
    expect(wishlist.addToWishlist).toHaveBeenCalledWith("prod-1");
  });
});
