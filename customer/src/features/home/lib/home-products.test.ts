import { describe, expect, it } from "vitest";

import { bestDiscount, featuredTabs, pickFeatured } from "@/features/home/lib/home-products";
import { categories, product } from "@/test/catalog-fixtures";

const items = [
  product({ id: "a", isFeatured: false, price: 100, compareAtPrice: null }),
  product({ id: "b", isFeatured: true, price: 90, compareAtPrice: 100 }),
  product({ id: "c", isFeatured: false, price: 50, compareAtPrice: 100 }),
  product({ id: "d", isFeatured: true, price: 80, compareAtPrice: 80 }),
];

describe("pickFeatured", () => {
  it("puts featured products first and keeps popularity order otherwise", () => {
    expect(pickFeatured(items).map((item) => item.id)).toEqual(["b", "d", "a", "c"]);
    expect(pickFeatured(items, 2).map((item) => item.id)).toEqual(["b", "d"]);
  });
});

describe("bestDiscount", () => {
  it("returns the deepest real saving", () => {
    expect(bestDiscount(items)).toBe(50);
  });

  it("returns null when no product is discounted", () => {
    expect(bestDiscount([items[0]!, items[3]!])).toBeNull();
    expect(bestDiscount([])).toBeNull();
  });
});

describe("featuredTabs", () => {
  it("starts with best sellers and new arrivals, then up to three categories", () => {
    const tabs = featuredTabs(categories);
    expect(tabs.slice(0, 2).map((tab) => tab.label)).toEqual(["Best Sellers", "New Arrivals"]);
    expect(tabs[0]!.query).toBeNull();
    expect(tabs[1]!.query).toEqual({ page: 1, limit: 5, sort: "newest" });
    expect(tabs.length).toBe(2 + Math.min(categories.length, 3));
    const first = categories[0]!;
    expect(tabs[2]).toMatchObject({ label: first.name, query: { category: first.slug }, viewAllHref: `/search?sort=popularity&category=${first.slug}` });
  });

  it("works before categories load", () => {
    expect(featuredTabs(undefined).map((tab) => tab.id)).toEqual(["best-sellers", "new-arrivals"]);
  });
});
