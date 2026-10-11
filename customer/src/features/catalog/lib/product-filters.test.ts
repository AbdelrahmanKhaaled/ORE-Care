import { describe, expect, it } from "vitest";

import { buildProductQuery, hasActiveFilters, parseProductFilters, patchFilterParams } from "@/features/catalog/lib/product-filters";

const parse = (query: string) => parseProductFilters(new URLSearchParams(query));

describe("parseProductFilters", () => {
  it("reads every supported filter from the query string", () => {
    expect(parse("search=%20vitamin%20c%20&category=serums&brand=cerave&sort=price_asc&page=3")).toEqual({
      search: "vitamin c",
      category: "serums",
      brand: "cerave",
      sort: "price_asc",
      page: 3,
    });
  });

  it("falls back to safe defaults for invalid or hand-edited values", () => {
    expect(parse("category=bad--slug@@&brand=%3Cscript%3E&sort=cheapest&page=-2")).toEqual({
      search: "",
      category: null,
      brand: null,
      sort: "newest",
      page: 1,
    });
  });

  it("caps the search term at the backend limit", () => {
    expect(parse(`search=${"a".repeat(150)}`).search).toHaveLength(100);
  });
});

describe("buildProductQuery", () => {
  it("lets URL filters override the page scope and omits empty values", () => {
    const filters = parse("category=vitamin-c&page=2");
    expect(buildProductQuery(filters, { category: "serums", brand: "cerave" }, 12)).toEqual({
      page: 2,
      limit: 12,
      sort: "newest",
      category: "vitamin-c",
      brand: "cerave",
    });
  });
});

describe("patchFilterParams", () => {
  it("resets to page 1 when a filter changes", () => {
    expect(patchFilterParams("brand=cerave&page=4", { sort: "popularity" })).toBe("brand=cerave&sort=popularity");
  });

  it("keeps other filters when paginating and drops defaults", () => {
    expect(patchFilterParams("search=serum&sort=newest", { page: 2 })).toBe("search=serum&sort=newest&page=2");
    expect(patchFilterParams("search=serum&page=2", { page: 1 })).toBe("search=serum");
    expect(patchFilterParams("sort=price_desc", { sort: "newest" })).toBe("");
  });

  it("removes cleared filters", () => {
    expect(patchFilterParams("search=serum&category=serums", { search: "  ", category: null })).toBe("");
  });
});

describe("hasActiveFilters", () => {
  it("ignores the page number", () => {
    expect(hasActiveFilters(parse("page=3"))).toBe(false);
    expect(hasActiveFilters(parse("sort=popularity"))).toBe(true);
  });
});
