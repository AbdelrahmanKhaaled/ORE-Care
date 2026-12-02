import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { brand, categories, page, product, serumsDetail } from "@/test/catalog-fixtures";
import { renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";

const nav = { pathname: "/categories/serums", search: "" };
const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const catalog = {
  listCategories: vi.fn(),
  getCategory: vi.fn(),
  listBrands: vi.fn(),
  getBrand: vi.fn(),
  listProducts: vi.fn(),
};
vi.mock("@/services/catalog.service", () => catalog);

const { CategoriesView } = await import("@/features/catalog/components/categories-view");
const { BrandsView } = await import("@/features/catalog/components/brands-view");
const { CategoryView } = await import("@/features/catalog/components/category-view");
const { BrandStoreView } = await import("@/features/catalog/components/brand-store-view");
const { SearchView } = await import("@/features/catalog/components/search-view");

const notFound = new ApiError("Not found", 404, "NOT_FOUND");
const serverError = new ApiError("Boom", 500, "INTERNAL_ERROR");

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  Object.values(catalog).forEach((fn) => fn.mockReset());
  router.push.mockReset();
  router.replace.mockReset();
  nav.pathname = "/categories/serums";
  nav.search = "";
  useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
  catalog.listCategories.mockResolvedValue(categories);
  catalog.listBrands.mockResolvedValue([brand]);
  catalog.listProducts.mockResolvedValue(page([product()]));
});

afterEach(cleanup);

describe("CategoriesView", () => {
  it("shows a skeleton, then category cards with product counts", async () => {
    renderWithClient(<CategoriesView />);
    expect(screen.getByRole("status", { name: "Loading categories" })).toBeTruthy();

    const cleansers = await screen.findByRole("link", { name: /Cleansers/ });
    expect(cleansers.getAttribute("href")).toBe("/categories/cleansers");
    expect(within(cleansers).getByText("8 products")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });

  it("shows the ERP hierarchy with Arabic names and finds subcategories by search", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithClient(<CategoriesView />);
    const serums = await screen.findByRole("link", { name: /^Serums/ });
    expect(within(serums).getByText("سيروم").getAttribute("dir")).toBe("rtl");

    const children = within(screen.getByRole("list", { name: "Serums subcategories" }));
    expect(children.getByRole("link", { name: "Vitamin C" }).getAttribute("href")).toBe("/categories/vitamin-c");

    fireEvent.change(screen.getByLabelText("Search categories"), { target: { value: "vitamin" } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    const match = screen.getByRole("link", { name: /Vitamin C/ });
    expect(match.getAttribute("href")).toBe("/categories/vitamin-c");
    expect(within(match).getByText("Serums")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Cleansers/ })).toBeNull();
    vi.useRealTimers();
  });

  it("filters categories locally and recovers from no matches", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithClient(<CategoriesView />);
    await screen.findByRole("link", { name: /Serums/ });

    fireEvent.change(screen.getByLabelText("Search categories"), { target: { value: "xyz" } });
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByText("No categories match")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show all categories" }));
    expect(screen.getByRole("link", { name: /Cleansers/ })).toBeTruthy();
    vi.useRealTimers();
  });

  it("shows an empty state when the catalog has no categories", async () => {
    catalog.listCategories.mockResolvedValue([]);
    renderWithClient(<CategoriesView />);
    expect(await screen.findByText("No categories yet")).toBeTruthy();
  });

  it("offers a retry after a failure", async () => {
    catalog.listCategories.mockRejectedValueOnce(serverError).mockResolvedValueOnce(categories);
    renderWithClient(<CategoriesView />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /Cleansers/ })).toBeTruthy();
  });
});

describe("BrandsView", () => {
  it("lists brands with tagline and count", async () => {
    renderWithClient(<BrandsView />);
    const card = await screen.findByRole("link", { name: /CeraVe/ });
    expect(card.getAttribute("href")).toBe("/brands/cerave");
    expect(within(card).getByText("Developed with Dermatologists")).toBeTruthy();
    expect(within(card).getByText("8 products")).toBeTruthy();
  });

  it("handles empty and error states", async () => {
    catalog.listBrands.mockRejectedValueOnce(serverError).mockResolvedValueOnce([]);
    renderWithClient(<BrandsView />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No brands yet")).toBeTruthy();
  });
});

describe("CategoryView", () => {
  beforeEach(() => {
    catalog.getCategory.mockResolvedValue(serumsDetail);
  });

  it("renders the category, its subcategories and its products from the API", async () => {
    renderWithClient(<CategoryView slug="serums" />);

    expect(await screen.findByRole("heading", { level: 1, name: "Serums" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toContain("Categories");
    expect(await screen.findByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(catalog.getCategory).toHaveBeenCalledWith("serums");
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 1, limit: 12, sort: "newest", category: "serums" });

    const chips = screen.getByRole("group", { name: "Subcategories" });
    fireEvent.click(within(chips).getByRole("button", { name: "Vitamin C" }));
    expect(router.push).toHaveBeenCalledWith("/categories/serums?category=vitamin-c", { scroll: false });
  });

  it("filters by brand through the URL", async () => {
    renderWithClient(<CategoryView slug="serums" />);
    await screen.findByRole("option", { name: "CeraVe" });
    fireEvent.change(screen.getByLabelText("Brand"), { target: { value: "cerave" } });
    expect(router.push).toHaveBeenCalledWith("/categories/serums?brand=cerave", { scroll: false });
  });

  it("shows a not-found state for an unknown slug", async () => {
    catalog.getCategory.mockRejectedValue(notFound);
    renderWithClient(<CategoryView slug="missing" />);
    expect(await screen.findByText("We couldn't find this category")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse all categories" }).getAttribute("href")).toBe("/categories");
  });

  it("shows an empty state when the category has no products", async () => {
    catalog.listProducts.mockResolvedValue(page([]));
    renderWithClient(<CategoryView slug="serums" />);
    expect(await screen.findByText("No products here yet")).toBeTruthy();
  });
});

describe("BrandStoreView", () => {
  beforeEach(() => {
    nav.pathname = "/brands/cerave";
    catalog.getBrand.mockResolvedValue(brand);
  });

  it("renders the brand banner and only that brand's products", async () => {
    renderWithClient(<BrandStoreView slug="cerave" />);
    expect(await screen.findByRole("heading", { level: 1, name: "CeraVe" })).toBeTruthy();
    expect(screen.getByText("Developed with Dermatologists")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 1, limit: 12, sort: "newest", brand: "cerave" });

    const chips = await screen.findByRole("group", { name: "Filter by category" });
    fireEvent.click(within(chips).getByRole("button", { name: "Cleansers" }));
    expect(router.push).toHaveBeenCalledWith("/brands/cerave?category=cleansers", { scroll: false });
  });

  it("shows a not-found state for an unknown brand", async () => {
    catalog.getBrand.mockRejectedValue(notFound);
    renderWithClient(<BrandStoreView slug="nope" />);
    expect(await screen.findByText("We couldn't find this brand")).toBeTruthy();
  });
});

describe("Search and filters", () => {
  beforeEach(() => {
    nav.pathname = "/search";
  });

  it("applies the URL filters to the products request", async () => {
    nav.search = "search=serum&brand=cerave&sort=price_asc&page=2";
    catalog.listProducts.mockResolvedValue(page([product()], { page: 2, total: 30, totalPages: 3 }));
    renderWithClient(<SearchView />);

    expect(await screen.findByText(/30 products/)).toBeTruthy();
    expect(catalog.listProducts).toHaveBeenCalledWith({ page: 2, limit: 12, sort: "price_asc", search: "serum", brand: "cerave" });
    expect(screen.getByRole("button", { name: "Page 2" }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(router.push).toHaveBeenCalledWith("/search?search=serum&brand=cerave&sort=price_asc&page=3", { scroll: false });
  });

  it("commits the search term after a pause and resets the page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    nav.search = "page=2";
    renderWithClient(<SearchView />);

    fireEvent.change(screen.getByLabelText("Search products"), { target: { value: "retinol " } });
    expect(router.replace).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(450));
    expect(router.replace).toHaveBeenCalledWith("/search?search=retinol", { scroll: false });
    vi.useRealTimers();
  });

  it("changes the sort order", async () => {
    renderWithClient(<SearchView />);
    fireEvent.change(screen.getByLabelText("Sort by"), { target: { value: "popularity" } });
    expect(router.push).toHaveBeenCalledWith("/search?sort=popularity", { scroll: false });
  });

  it("explains an empty result and clears the filters", async () => {
    nav.search = "search=zzz";
    catalog.listProducts.mockResolvedValue(page([]));
    renderWithClient(<SearchView />);

    expect(await screen.findByText("No products match")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    expect(router.push).toHaveBeenCalledWith("/search", { scroll: false });
  });

  it("retries a failed products request", async () => {
    catalog.listProducts.mockRejectedValueOnce(serverError).mockResolvedValueOnce(page([product()]));
    renderWithClient(<SearchView />);

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(catalog.listProducts).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("heading", { name: "Hydrating Cleanser" })).toBeTruthy();
  });
});
