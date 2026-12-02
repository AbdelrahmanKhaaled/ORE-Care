import { describe, expect, it } from "vitest";

import { brandHref, categoryHref, productHref } from "@/features/catalog/lib/catalog-routes";
import { categoryFilterOptions, flattenCategoryTree, searchCategories } from "@/features/catalog/lib/category-tree";
import { arabicDescription, arabicName, displayDescription, displayName } from "@/features/catalog/lib/localized-text";
import { effectiveCompareAtPrice } from "@/features/catalog/lib/pricing";
import {
  clampQuantity,
  insufficientStock,
  isPurchasable,
  maxQuantityFor,
  orderedImages,
  relatedProductsQuery,
  sizeLabel,
} from "@/features/product/lib/product-detail";
import { categories, product, productDetail, SOLD_OUT } from "@/test/catalog-fixtures";
import { ApiError } from "@/types/api-error";

describe("catalog routes", () => {
  it("builds one product route used by every card and link", () => {
    expect(productHref("hydrating-cleanser")).toBe("/products/hydrating-cleanser");
    expect(categoryHref("serums")).toBe("/categories/serums");
    expect(brandHref("cerave")).toBe("/brands/cerave");
  });
});

describe("product size and availability", () => {
  it("labels the ERP size with its unit, or nothing without a size", () => {
    expect(sizeLabel(productDetail())).toBe("236 ml");
    expect(sizeLabel({ sizeValue: 1.7, sizeUnit: "OZ" })).toBe("1.7 oz");
    expect(sizeLabel({ sizeValue: 50, sizeUnit: "G" })).toBe("50 g");
    expect(sizeLabel({ sizeValue: null, sizeUnit: null })).toBeNull();
  });

  it("only treats products with sellable stock as purchasable", () => {
    expect(isPurchasable(productDetail())).toBe(true);
    expect(isPurchasable(productDetail({ stockStatus: "LOW_STOCK", availableQuantity: 1 }))).toBe(true);
    expect(isPurchasable(productDetail({ ...SOLD_OUT, stockStatus: "OUT_OF_STOCK" }))).toBe(false);
    expect(isPurchasable(product({ inStock: true, availableQuantity: 0 }))).toBe(false);
  });
});

describe("pricing", () => {
  it("strikes through the ERP compare-at price only when it is above the price", () => {
    expect(effectiveCompareAtPrice(product())).toBe(480);
    expect(effectiveCompareAtPrice(product({ compareAtPrice: null }))).toBeNull();
    expect(effectiveCompareAtPrice(product({ compareAtPrice: 400 }))).toBeNull();
  });

  it("falls back to the regular price when only a lower sale price is sent", () => {
    const onSale = product({ price: 29, regularPrice: 34, salePrice: 29, compareAtPrice: null, onSale: true });
    expect(effectiveCompareAtPrice(onSale)).toBe(34);
    expect(effectiveCompareAtPrice({ ...onSale, onSale: false })).toBe(34);
    expect(effectiveCompareAtPrice(product({ price: 34, regularPrice: 34, salePrice: null, compareAtPrice: null }))).toBeNull();
  });
});

describe("localized ERP text", () => {
  it("prefers the English name and keeps a distinct Arabic name as secondary text", () => {
    expect(displayName(product())).toBe("Hydrating Cleanser");
    expect(arabicName(product())).toBe("غسول مرطب");
    expect(displayName(product({ name: "غسول", nameEn: null, nameAr: "غسول" }))).toBe("غسول");
    expect(arabicName(product({ name: "غسول", nameEn: null, nameAr: "غسول" }))).toBeNull();
    expect(arabicName(product({ nameAr: "  " }))).toBeNull();
  });

  it("prefers the English description and exposes the Arabic one separately", () => {
    expect(displayDescription(productDetail())).toBe("Cleanses without disrupting the skin barrier.");
    expect(arabicDescription(productDetail())).toBe("ينظف دون الإضرار بحاجز البشرة.");
    expect(displayDescription(productDetail({ descriptionEn: null, description: "Fallback" }))).toBe("Fallback");
    expect(arabicDescription(productDetail({ descriptionAr: null }))).toBeNull();
  });
});

describe("category tree", () => {
  it("flattens the ERP hierarchy parents first and labels subcategories with their path", () => {
    expect(flattenCategoryTree(categories).map(({ category, depth }) => [category.slug, depth])).toEqual([
      ["cleansers", 0],
      ["serums", 0],
      ["vitamin-c", 1],
    ]);
    expect(categoryFilterOptions(categories)).toEqual([
      { value: "cleansers", label: "Cleansers" },
      { value: "serums", label: "Serums" },
      { value: "vitamin-c", label: "Serums › Vitamin C" },
    ]);
    expect(flattenCategoryTree(undefined)).toEqual([]);
  });

  it("searches every level by English or Arabic name", () => {
    expect(searchCategories(categories, "vitamin").map(({ category }) => category.slug)).toEqual(["vitamin-c"]);
    expect(searchCategories(categories, "سيروم").map(({ category }) => category.slug)).toEqual(["serums"]);
    expect(searchCategories(categories, "")).toHaveLength(3);
  });
});

describe("quantity", () => {
  it("limits quantity to stock and the per-line cart limit", () => {
    expect(maxQuantityFor(productDetail({ availableQuantity: 3 }))).toBe(3);
    expect(maxQuantityFor(productDetail({ availableQuantity: 250 }))).toBe(99);
    expect(maxQuantityFor(productDetail(SOLD_OUT))).toBe(1);
  });

  it("clamps typed values into range", () => {
    expect(clampQuantity(5, 3)).toBe(3);
    expect(clampQuantity(0, 3)).toBe(1);
    expect(clampQuantity(-4, 3)).toBe(1);
    expect(clampQuantity(2.7, 3)).toBe(2);
    expect(clampQuantity(Number.NaN, 3)).toBe(1);
  });
});

describe("images and related products", () => {
  it("puts the primary image first, then the ERP order", () => {
    expect(orderedImages(productDetail().images).map((image) => image.id)).toEqual(["img-1", "img-2"]);
  });

  it("asks for best sellers in the first category, the brand, or the whole catalog", () => {
    expect(relatedProductsQuery(productDetail())).toEqual({ page: 1, limit: 5, sort: "popularity", category: "cleansers" });
    expect(relatedProductsQuery(productDetail({ categories: [] }))).toEqual({ page: 1, limit: 5, sort: "popularity", brand: "cerave" });
    expect(relatedProductsQuery(productDetail({ categories: [], brand: null }))).toEqual({ page: 1, limit: 5, sort: "popularity" });
  });
});

describe("insufficientStock", () => {
  it("reads the available units from a 409 conflict", () => {
    expect(insufficientStock(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 2, requested: 5 }))).toEqual({ available: 2 });
    expect(insufficientStock(new ApiError("Insufficient stock", 409))).toEqual({ available: 0 });
    expect(insufficientStock(new ApiError("Nope", 400))).toBeNull();
    expect(insufficientStock(new Error("boom"))).toBeNull();
  });
});
