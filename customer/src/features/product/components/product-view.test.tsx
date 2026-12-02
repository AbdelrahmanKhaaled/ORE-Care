import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { page, product, productDetail, SOLD_OUT } from "@/test/catalog-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Cart } from "@/types/cart";
import type { ProductReview, ProductReviewPage } from "@/types/review";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/products/hydrating-cleanser" }));

const catalog = { getProduct: vi.fn(), listProducts: vi.fn() };
vi.mock("@/services/catalog.service", () => catalog);

const cart = { getCart: vi.fn(), addCartItem: vi.fn() };
vi.mock("@/services/cart.service", () => cart);

const wishlist = { getWishlist: vi.fn(), addToWishlist: vi.fn(), removeFromWishlist: vi.fn() };
vi.mock("@/services/wishlist.service", () => wishlist);

const reviewsService = { listProductReviews: vi.fn() };
vi.mock("@/services/reviews.service", () => reviewsService);

const { ProductView } = await import("@/features/product/components/product-view");
const { CartIndicator } = await import("@/components/layout/cart-indicator");

function cartWith(totalItems: number): Cart {
  const totalPrice = totalItems * 430;
  return { id: "cart-1", items: [], summary: { totalItems, totalPrice, couponDiscount: 0, total: totalPrice }, coupon: null };
}

function signIn() {
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
}

function renderProduct() {
  return renderWithClient(
    <>
      <CartIndicator />
      <ProductView slug="hydrating-cleanser" />
    </>,
  );
}

const addButton = () => screen.getByRole("button", { name: /Add to cart|Adding…|Out of stock/ });

beforeEach(() => {
  router.push.mockReset();
  [...Object.values(catalog), ...Object.values(cart), ...Object.values(wishlist), ...Object.values(reviewsService)].forEach((fn) =>
    fn.mockReset(),
  );
  reviewsService.listProductReviews.mockResolvedValue(reviewPage([]));
  catalog.getProduct.mockResolvedValue(productDetail());
  catalog.listProducts.mockResolvedValue(page([product({ id: "prod-2", name: "Foaming Cleanser", slug: "foaming-cleanser" })]));
  cart.getCart.mockResolvedValue(cartWith(0));
  wishlist.getWishlist.mockResolvedValue({ items: [], totalItems: 0 });
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
});

afterEach(cleanup);

describe("ProductView loading and errors", () => {
  it("shows a skeleton, then the product with gallery, price, targets and details", async () => {
    renderProduct();
    expect(screen.getByRole("status", { name: "Loading product" })).toBeTruthy();

    expect(await screen.findByRole("heading", { level: 1, name: "Hydrating Cleanser" })).toBeTruthy();
    expect(catalog.getProduct).toHaveBeenCalledWith("hydrating-cleanser");
    expect(screen.getByRole("link", { name: "CeraVe" }).getAttribute("href")).toBe("/brands/cerave");
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Cleansers" }).getAttribute("href")).toBe(
      "/categories/cleansers",
    );
    expect(screen.getByText("Rated 4.8 out of 5 from 12 reviews")).toBeTruthy();
    expect(screen.getByText("40 purchases")).toBeTruthy();
    expect(screen.queryByText("From")).toBeNull();
    expect(screen.getByText("Save 10%")).toBeTruthy();
    expect(screen.getByText("480 SAR").className).toContain("line-through");
    const arabic = screen.getByText("غسول مرطب");
    expect(arabic.getAttribute("dir")).toBe("rtl");
    expect(arabic.getAttribute("lang")).toBe("ar");
    expect(screen.getByText("CRV-HYD-236")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Description (Arabic)" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("Featured")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Hydrating Cleanser bottle" }).getAttribute("src")).toBe("https://cdn.test/cleanser.jpg");
    expect(screen.getByText("Dry Skin")).toBeTruthy();
    expect(screen.getByText("Dryness")).toBeTruthy();
    expect(screen.queryByText("Goals")).toBeNull();
    expect(screen.getByText("Ceramides")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "How to use" })).toBeTruthy();
  });

  it("moves through gallery images with thumbnails and arrow keys", async () => {
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    fireEvent.click(screen.getByRole("button", { name: "Show image 2 of 2" }));
    expect(screen.getByRole("img", { name: "Hydrating Cleanser, image 2 of 2" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show image 2 of 2" }).getAttribute("aria-current")).toBe("true");

    fireEvent.keyDown(screen.getByRole("group", { name: "Hydrating Cleanser images" }), { key: "ArrowRight" });
    expect(screen.getByRole("img", { name: "Hydrating Cleanser bottle" })).toBeTruthy();
  });

  it("shows a not-found state for a missing product", async () => {
    catalog.getProduct.mockRejectedValue(new ApiError("Product not found", 404, "NOT_FOUND"));
    renderProduct();
    expect(await screen.findByRole("heading", { name: "We couldn't find this product" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse categories" }).getAttribute("href")).toBe("/categories");
  });

  it("offers a retry when the product fails to load", async () => {
    catalog.getProduct.mockRejectedValueOnce(new ApiError("Boom", 500)).mockResolvedValueOnce(productDetail());
    renderProduct();

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Hydrating Cleanser" })).toBeTruthy();
  });
});

describe("ProductView stock and quantity", () => {
  it("buys the product directly: no size selector, its own size and stock", async () => {
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("group", { name: /Size/ })).toBeNull();
    expect(screen.getByText("236 ml")).toBeTruthy();
    expect(screen.getByText("In stock, ready to ship")).toBeTruthy();
    expect((addButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the sale price with the regular price struck through when INBUCO sends a sale price", async () => {
    catalog.getProduct.mockResolvedValue(productDetail({ price: 29, regularPrice: 34, salePrice: 29, compareAtPrice: null, onSale: true }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByText("29 SAR")).toBeTruthy();
    expect(screen.getByText("34 SAR").className).toContain("line-through");
    expect(screen.getByText("Save 15%")).toBeTruthy();
  });

  it("shows a single price without a discount when there is none", async () => {
    catalog.getProduct.mockResolvedValue(productDetail({ compareAtPrice: null }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByText("430 SAR")).toBeTruthy();
    expect(screen.queryByText(/^Save/)).toBeNull();
    expect(document.querySelector(".line-through")).toBeNull();
  });

  it("renders a product without a brand or size", async () => {
    catalog.getProduct.mockResolvedValue(productDetail({ brand: null, sizeValue: null, sizeUnit: null, sku: null, categories: [] }));
    renderProduct();
    await screen.findByRole("heading", { level: 1, name: "Hydrating Cleanser" });

    expect(screen.queryByRole("link", { name: "CeraVe" })).toBeNull();
    expect(screen.queryByText("Size")).toBeNull();
    expect(await screen.findByText("More to explore")).toBeTruthy();
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 1, limit: 5, sort: "popularity" });
  });

  it("warns when stock is low", async () => {
    catalog.getProduct.mockResolvedValue(productDetail({ stockStatus: "LOW_STOCK", availableQuantity: 3 }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Hurry, only 3 left")).toBeTruthy();
  });

  it("blocks adding an out-of-stock product with a clear message", async () => {
    signIn();
    catalog.getProduct.mockResolvedValue(productDetail({ ...SOLD_OUT, stockStatus: "OUT_OF_STOCK" }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    expect(screen.getByText("Currently unavailable")).toBeTruthy();
    expect(screen.getByText("Currently out of stock")).toBeTruthy();
    expect(addButton().textContent).toContain("Out of stock");
    expect((addButton() as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(addButton());
    expect(cart.addCartItem).not.toHaveBeenCalled();
  });

  it("keeps the quantity between 1 and the stock left", async () => {
    catalog.getProduct.mockResolvedValue(productDetail({ stockStatus: "LOW_STOCK", availableQuantity: 3 }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    const input = screen.getByLabelText("Quantity") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "50" } });
    fireEvent.blur(input);
    expect(input.value).toBe("3");
    expect(screen.getByText("Only 3 available")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Increase quantity" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("1");
    expect(screen.getByText("Quantity must be at least 1")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Decrease quantity" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    expect(input.value).toBe("2");
    expect(screen.queryByText("Quantity must be at least 1")).toBeNull();
  });
});

describe("ProductView add to cart", () => {
  it("sends guests to sign in and back to this product", async () => {
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    fireEvent.click(addButton());
    expect(router.push).toHaveBeenCalledWith("/login?next=%2Fproducts%2Fhydrating-cleanser");
    expect(cart.addCartItem).not.toHaveBeenCalled();
  });

  it("adds the product and quantity once, then updates the cart badge", async () => {
    signIn();
    let resolveAdd: (value: Cart) => void = () => undefined;
    cart.addCartItem.mockImplementation(() => new Promise<Cart>((resolve) => (resolveAdd = resolve)));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });
    expect((await screen.findByRole("link", { name: "Cart, 0 items" })).getAttribute("href")).toBe("/cart");

    fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    fireEvent.click(addButton());
    await waitFor(() => expect(addButton().getAttribute("aria-busy")).toBe("true"));
    fireEvent.click(addButton());

    expect(cart.addCartItem).toHaveBeenCalledTimes(1);
    expect(cart.addCartItem).toHaveBeenCalledWith({ productId: "prod-1", quantity: 2 });

    resolveAdd(cartWith(2));
    expect(await screen.findByText("Added 2 × Hydrating Cleanser. Your cart now has 2 items.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cart, 2 items" })).toBeTruthy();
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("1");
  });

  it("explains insufficient stock and refreshes availability", async () => {
    signIn();
    cart.addCartItem.mockRejectedValue(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 2, requested: 4 }));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    fireEvent.click(addButton());

    expect(await screen.findByText("Only 2 of this product are in stock, including any already in your cart.")).toBeTruthy();
    await waitFor(() => expect(catalog.getProduct).toHaveBeenCalledTimes(2));
  });

  it("shows other API errors without losing the chosen quantity", async () => {
    signIn();
    cart.addCartItem.mockRejectedValue(new ApiError("Quantity per item cannot exceed 99", 400, "BAD_REQUEST"));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });

    fireEvent.click(screen.getByRole("button", { name: "Increase quantity" }));
    fireEvent.click(addButton());

    expect(await screen.findByText("Quantity per item cannot exceed 99")).toBeTruthy();
    expect((screen.getByLabelText("Quantity") as HTMLInputElement).value).toBe("2");
  });
});

describe("ProductView wishlist", () => {
  it("sends guests to sign in from the heart", async () => {
    renderProduct();
    await screen.findByRole("heading", { level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Save Hydrating Cleanser to wishlist" }));
    expect(router.push).toHaveBeenCalledWith("/login?next=%2Fproducts%2Fhydrating-cleanser");
  });

  it("saves optimistically and rolls back when the request fails", async () => {
    signIn();
    let rejectAdd: (error: unknown) => void = () => undefined;
    wishlist.addToWishlist.mockImplementation(() => new Promise((_, reject) => (rejectAdd = reject)));
    renderProduct();
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(wishlist.getWishlist).toHaveBeenCalled());

    const heart = screen.getByRole("button", { name: "Save Hydrating Cleanser to wishlist" });
    await waitFor(() => expect(heart.getAttribute("aria-pressed")).toBe("false"));
    fireEvent.click(heart);

    const saved = await screen.findByRole("button", { name: "Remove Hydrating Cleanser from wishlist" });
    expect(saved.getAttribute("aria-pressed")).toBe("true");
    expect(saved.getAttribute("aria-busy")).toBe("true");
    expect(wishlist.addToWishlist).toHaveBeenCalledWith("prod-1");

    rejectAdd(new ApiError("Boom", 500));
    expect(await screen.findByRole("button", { name: "Save Hydrating Cleanser to wishlist" })).toBeTruthy();
  });
});

describe("ProductView related products", () => {
  it("lists best sellers from the same category without the current product", async () => {
    catalog.listProducts.mockResolvedValue(
      page([product({ id: "prod-1", name: "Hydrating Cleanser" }), product({ id: "prod-2", name: "Foaming Cleanser", slug: "foaming-cleanser" })]),
    );
    renderProduct();

    const list = await screen.findByRole("list", { name: "Related products" });
    expect(within(list).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Foaming Cleanser"]);
    expect(within(list).getByRole("link", { name: "Foaming Cleanser" }).getAttribute("href")).toBe("/products/foaming-cleanser");
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 1, limit: 5, sort: "popularity", category: "cleansers" });
  });

  it("shows an empty state when nothing else is in the collection", async () => {
    catalog.listProducts.mockResolvedValue(page([product({ id: "prod-1" })]));
    renderProduct();
    expect(await screen.findByText("Nothing similar yet")).toBeTruthy();
  });

  it("retries related products after an error", async () => {
    catalog.listProducts.mockRejectedValueOnce(new ApiError("Boom", 500)).mockResolvedValueOnce(page([product({ id: "prod-3", name: "Night Cream" })]));
    renderProduct();

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Night Cream" })).toBeTruthy();
  });
});

describe("ProductView customer reviews", () => {
  const reviews: ProductReview[] = [
    review({ reviewerName: "Salma Adel", rating: 5, comment: "My skin feels so soft after a week." }),
    review({ reviewerName: "Mona", rating: 4, comment: null, isVerifiedPurchase: false }),
    review({ reviewerName: "Yara Mostafa", rating: 3, comment: "Gentle, but the scent is strong." }),
    review({ reviewerName: "Hana Ali", rating: 5, comment: "Repurchasing for sure." }),
  ];

  /** jsdom has no layout: 300px slides in a 600px viewport, so the track can start at slides 1 to 3. */
  function stubSlideGeometry() {
    const scrollTo = vi.fn(function (this: HTMLElement, options: ScrollToOptions) {
      this.scrollLeft = options.left ?? 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(1200);
    Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: scrollTo });
    return scrollTo;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("shows the newest published reviews under the product details", async () => {
    reviewsService.listProductReviews.mockResolvedValue(reviewPage(reviews, 12));
    renderProduct();

    const carousel = await screen.findByRole("region", { name: "Customer reviews" });
    expect(reviewsService.listProductReviews).toHaveBeenCalledWith("prod-1", { page: 1, limit: 12, sort: "newest" });
    expect(screen.getByRole("heading", { level: 2, name: "What customers say" })).toBeTruthy();
    expect(screen.getByText("Based on 12 reviews")).toBeTruthy();

    const first = within(carousel).getByRole("group", { name: "Review 1 of 4, by Salma Adel" });
    expect(within(first).getByRole("img", { name: "Rated 5 out of 5" })).toBeTruthy();
    expect(within(first).getByText("“My skin feels so soft after a week.”")).toBeTruthy();
    expect(within(first).getByText("Verified purchase")).toBeTruthy();
    expect(within(first).getByText("SA")).toBeTruthy();

    const second = within(carousel).getByRole("group", { name: "Review 2 of 4, by Mona" });
    expect(within(second).getByText("Rated without a written review.")).toBeTruthy();
    expect(within(second).queryByText("Verified purchase")).toBeNull();

    const sections = [...document.querySelectorAll("section[aria-labelledby]")].map((section) => section.getAttribute("aria-labelledby"));
    expect(sections.indexOf("product-reviews")).toBe(sections.indexOf("product-details") + 1);
  });

  it("invites buyers to review when nothing is published yet", async () => {
    renderProduct();
    expect(await screen.findByText("No reviews yet", { selector: "p" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Customer reviews" })).toBeNull();
  });

  it("moves with the arrows and dots, wraps around and plays on its own until paused", async () => {
    const scrollTo = stubSlideGeometry();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    reviewsService.listProductReviews.mockResolvedValue(reviewPage(reviews));
    renderProduct();

    await screen.findByRole("region", { name: "Customer reviews" });
    const dots = await screen.findAllByRole("button", { name: /^Show review \d$/ });
    expect(dots).toHaveLength(3);
    expect(dots[0]!.getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Next review" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 300, behavior: "smooth" });
    expect(dots[1]!.getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Show review 3" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 600, behavior: "smooth" });
    fireEvent.click(screen.getByRole("button", { name: "Next review" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: "smooth" });
    fireEvent.click(screen.getByRole("button", { name: "Previous review" }));
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 600, behavior: "smooth" });

    fireEvent.click(screen.getByRole("button", { name: "Show review 1" }));
    scrollTo.mockClear();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 300, behavior: "smooth" });

    fireEvent.click(screen.getByRole("button", { name: "Pause reviews" }));
    scrollTo.mockClear();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Play reviews" })).toBeTruthy();
  });
});

function review(overrides: Partial<ProductReview> = {}): ProductReview {
  return {
    rating: 5,
    comment: "Lovely.",
    reviewerName: "Customer",
    isVerifiedPurchase: true,
    createdAt: "2026-09-12T10:00:00.000Z",
    updatedAt: "2026-09-12T10:00:00.000Z",
    ...overrides,
  };
}

function reviewPage(items: ProductReview[], total = items.length): ProductReviewPage {
  return { items, pagination: { page: 1, limit: 12, total, totalPages: total > 0 ? 1 : 0 } };
}
