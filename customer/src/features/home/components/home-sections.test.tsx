import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { brand, categories, page, product, productDetail, variant } from "@/test/catalog-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Cart } from "@/types/cart";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

const catalog = { listCategories: vi.fn(), listBrands: vi.fn(), listProducts: vi.fn(), getProduct: vi.fn() };
vi.mock("@/services/catalog.service", () => catalog);

const cart = { getCart: vi.fn(), addCartItem: vi.fn() };
vi.mock("@/services/cart.service", () => cart);

const wishlist = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlist);

const notify = { notifySuccess: vi.fn(), notifyError: vi.fn(), notifyInfo: vi.fn() };
vi.mock("@/lib/notify", () => notify);

const { HomeCategories } = await import("@/features/home/components/home-categories");
const { HomeBrands } = await import("@/features/home/components/home-brands");
const { HomeFeatured } = await import("@/features/home/components/home-featured");
const { HomeOffer } = await import("@/features/home/components/home-offer");
const { HomeRoutine } = await import("@/features/home/components/home-routine");

const spotlight = [
  product({ id: "plain", name: "Plain Lotion", slug: "plain-lotion", isFeatured: false, compareAtPrice: null }),
  product({ id: "star", name: "Star Serum", slug: "star-serum", isFeatured: true, price: 300, compareAtPrice: 400 }),
  product({ id: "sale", name: "Sale Cream", slug: "sale-cream", isFeatured: false, price: 450, compareAtPrice: 500, hasMultipleVariants: true }),
];

const emptyCart: Cart = { id: "cart-1", items: [], summary: { totalItems: 1, totalPrice: 300, couponDiscount: 0, total: 300 }, coupon: null };

beforeEach(() => {
  [...Object.values(catalog), ...Object.values(cart), ...Object.values(wishlist), ...Object.values(notify)].forEach((fn) => fn.mockReset());
  router.push.mockReset();
  catalog.listCategories.mockResolvedValue(categories);
  wishlist.getWishlist.mockResolvedValue({ items: [], totalItems: 0 });
  cart.getCart.mockResolvedValue(emptyCart);
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
});

afterEach(cleanup);

describe("HomeFeatured", () => {
  it("shows featured best sellers first, then switches tabs to new arrivals and categories", async () => {
    catalog.listProducts.mockResolvedValue(page(spotlight));
    renderWithClient(<HomeFeatured />);

    expect(screen.getByRole("status", { name: "Loading best sellers products" })).toBeTruthy();
    const best = await screen.findByRole("list", { name: "Best Sellers products" });
    expect(within(best).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Star Serum", "Plain Lotion", "Sale Cream"]);
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 1, limit: 24, sort: "popularity" });
    expect(screen.getByRole("link", { name: /View All/ }).getAttribute("href")).toBe("/search?sort=popularity");

    catalog.listProducts.mockResolvedValue(page([product({ id: "fresh", name: "Fresh Toner" })]));
    fireEvent.click(screen.getByRole("tab", { name: "New Arrivals" }));
    expect(screen.getByRole("tab", { name: "New Arrivals" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByRole("heading", { name: "Fresh Toner" })).toBeTruthy();
    expect(catalog.listProducts).toHaveBeenLastCalledWith({ page: 1, limit: 5, sort: "newest" });

    fireEvent.click(await screen.findByRole("tab", { name: "Serums" }));
    await waitFor(() => expect(catalog.listProducts).toHaveBeenLastCalledWith({ page: 1, limit: 5, sort: "popularity", category: "serums" }));
    expect(screen.getByRole("link", { name: /View All/ }).getAttribute("href")).toBe("/search?sort=popularity&category=serums");
  });

  it("offers a retry when products fail to load", async () => {
    catalog.listProducts.mockRejectedValueOnce(new ApiError("Boom", 500)).mockResolvedValueOnce(page(spotlight));
    renderWithClient(<HomeFeatured />);

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Star Serum" })).toBeTruthy();
  });
});

describe("Quick Add to Cart", () => {
  it("sends guests to sign in first", async () => {
    catalog.listProducts.mockResolvedValue(page(spotlight));
    renderWithClient(<HomeFeatured />);

    fireEvent.click(await screen.findByRole("button", { name: "Add to Cart: Star Serum" }));
    expect(router.push).toHaveBeenCalledWith("/login");
    expect(cart.addCartItem).not.toHaveBeenCalled();
  });

  it("adds a single-size product straight to the cart", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    catalog.listProducts.mockResolvedValue(page(spotlight));
    catalog.getProduct.mockResolvedValue(productDetail({ slug: "star-serum", name: "Star Serum", variants: [variant({ id: "var-star" })] }));
    cart.addCartItem.mockResolvedValue(emptyCart);
    renderWithClient(<HomeFeatured />);

    fireEvent.click(await screen.findByRole("button", { name: "Add to Cart: Star Serum" }));
    await waitFor(() => expect(cart.addCartItem).toHaveBeenCalledWith({ variantId: "var-star", quantity: 1 }));
    expect(catalog.getProduct).toHaveBeenCalledWith("star-serum");
    await waitFor(() => expect(notify.notifySuccess).toHaveBeenCalledWith("Added to your cart", "Star Serum"));
  });

  it("opens the product page to choose a size when there are several", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    catalog.listProducts.mockResolvedValue(page(spotlight));
    renderWithClient(<HomeFeatured />);

    fireEvent.click(await screen.findByRole("button", { name: "Choose Size: Sale Cream" }));
    expect(router.push).toHaveBeenCalledWith("/products/sale-cream");
    expect(catalog.getProduct).not.toHaveBeenCalled();
  });

  it("says when the only size is sold out", async () => {
    useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
    catalog.listProducts.mockResolvedValue(page(spotlight));
    catalog.getProduct.mockResolvedValue(productDetail({ variants: [variant({ stockStatus: "OUT_OF_STOCK", availableQuantity: 0 })] }));
    renderWithClient(<HomeFeatured />);

    fireEvent.click(await screen.findByRole("button", { name: "Add to Cart: Plain Lotion" }));
    await waitFor(() => expect(notify.notifyInfo).toHaveBeenCalledWith("Out of stock", "Plain Lotion is sold out right now."));
    expect(cart.addCartItem).not.toHaveBeenCalled();
  });
});

describe("HomeOffer", () => {
  it("shows the deepest live discount", async () => {
    catalog.listProducts.mockResolvedValue(page(spotlight));
    renderWithClient(<HomeOffer />);

    expect(await screen.findByText(/Up to 25% OFF on selected skincare/)).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Shop the Collection/ }).getAttribute("href")).toBe("/search?sort=popularity");
  });

  it("drops the saving when nothing is discounted", async () => {
    catalog.listProducts.mockResolvedValue(page([spotlight[0]!]));
    renderWithClient(<HomeOffer />);

    expect(await screen.findByText(/Dermatologist-trusted skincare/)).toBeTruthy();
    expect(screen.queryByText(/Up to/)).toBeNull();
  });
});

describe("Home categories and brands", () => {
  it("links categories and brands from real data", async () => {
    catalog.listBrands.mockResolvedValue([brand]);
    renderWithClient(
      <>
        <HomeCategories />
        <HomeBrands />
      </>,
    );

    expect((await screen.findByRole("link", { name: /Serums/ })).getAttribute("href")).toBe("/categories/serums");
    expect((await screen.findByRole("link", { name: /CeraVe/ })).getAttribute("href")).toBe("/brands/cerave");
    expect(screen.getAllByRole("link", { name: /^View All/ }).map((link) => link.getAttribute("href"))).toEqual(["/categories", "/brands"]);
  });

  it("shows error and empty states", async () => {
    catalog.listCategories.mockRejectedValue(new ApiError("Boom", 500));
    catalog.listBrands.mockResolvedValue([]);
    renderWithClient(
      <>
        <HomeCategories />
        <HomeBrands />
      </>,
    );

    expect(await screen.findByText("Categories didn't load")).toBeTruthy();
    expect(await screen.findByText("No brands yet")).toBeTruthy();
  });
});

describe("HomeRoutine", () => {
  it("switches between morning and evening steps linked to categories", () => {
    renderWithClient(<HomeRoutine />);

    const steps = () => within(screen.getByRole("tabpanel")).getAllByRole("link");
    expect(steps().map((link) => link.getAttribute("href"))).toEqual(["/categories/cleansers", "/categories/serums", "/categories/moisturizers", "/categories/sunscreen"]);

    fireEvent.click(screen.getByRole("tab", { name: "Evening Routine" }));
    expect(screen.getByRole("tab", { name: "Evening Routine" }).getAttribute("aria-selected")).toBe("true");
    expect(within(screen.getByRole("tabpanel")).getByText("Night Moisturizer")).toBeTruthy();
    expect(steps()[1]!.getAttribute("href")).toBe("/categories/treatments");
  });
});
