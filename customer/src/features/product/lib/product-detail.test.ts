import { describe, expect, it } from "vitest";

import { brandHref, categoryHref, productHref } from "@/features/catalog/lib/catalog-routes";
import {
  clampQuantity,
  initialVariantId,
  insufficientStock,
  isProductAvailable,
  isPurchasable,
  maxQuantityFor,
  orderedImages,
  priceSummary,
  relatedProductsQuery,
  variantLabel,
} from "@/features/product/lib/product-detail";
import { productDetail, variant } from "@/test/catalog-fixtures";
import { ApiError } from "@/types/api-error";

describe("catalog routes", () => {
  it("builds one product route used by every card and link", () => {
    expect(productHref("hydrating-cleanser")).toBe("/products/hydrating-cleanser");
    expect(categoryHref("serums")).toBe("/categories/serums");
    expect(brandHref("cerave")).toBe("/brands/cerave");
  });
});

describe("variants", () => {
  it("labels sizes with their unit and falls back for sizeless variants", () => {
    expect(variantLabel(variant())).toBe("236 ml");
    expect(variantLabel(variant({ sizeValue: 1.7, sizeUnit: "OZ" }))).toBe("1.7 oz");
    expect(variantLabel(variant({ sizeValue: 50, sizeUnit: "G" }))).toBe("50 g");
    expect(variantLabel(variant({ sizeValue: null, sizeUnit: null }))).toBe("Standard");
    expect(variantLabel(variant({ sizeValue: null, sizeUnit: null }), 2)).toBe("Option 3");
  });

  it("treats out-of-stock or empty variants as not purchasable", () => {
    expect(isPurchasable(variant())).toBe(true);
    expect(isPurchasable(variant({ stockStatus: "LOW_STOCK", availableQuantity: 1 }))).toBe(true);
    expect(isPurchasable(variant({ stockStatus: "OUT_OF_STOCK", availableQuantity: 0 }))).toBe(false);
    expect(isPurchasable(variant({ availableQuantity: 0 }))).toBe(false);
    expect(isPurchasable(variant({ isActive: false }))).toBe(false);
  });

  it("knows when a whole product is unavailable", () => {
    expect(isProductAvailable(productDetail())).toBe(true);
    expect(isProductAvailable(productDetail({ variants: [] }))).toBe(false);
    expect(isProductAvailable(productDetail({ variants: [variant({ stockStatus: "OUT_OF_STOCK", availableQuantity: 0 })] }))).toBe(false);
  });

  it("preselects only when there is a single size", () => {
    expect(initialVariantId(productDetail())).toBeNull();
    expect(initialVariantId(productDetail({ variants: [variant()] }))).toBe("var-236");
    expect(initialVariantId(productDetail({ variants: [] }))).toBeNull();
  });

  it("summarises the price before and after a size is chosen", () => {
    const product = productDetail();
    expect(priceSummary(product, null)).toEqual({ price: 430, compareAtPrice: 480, from: true });
    expect(priceSummary(product, product.variants[1]!)).toEqual({ price: 690, compareAtPrice: null, from: false });
    expect(priceSummary(productDetail({ variants: [variant(), variant({ id: "b" })] }), null)?.from).toBe(false);
    expect(priceSummary(productDetail({ variants: [] }), null)).toBeNull();
  });
});

describe("quantity", () => {
  it("limits quantity to stock and the per-line cart limit", () => {
    expect(maxQuantityFor(variant({ availableQuantity: 3 }))).toBe(3);
    expect(maxQuantityFor(variant({ availableQuantity: 250 }))).toBe(99);
    expect(maxQuantityFor(variant({ stockStatus: "OUT_OF_STOCK", availableQuantity: 0 }))).toBe(1);
    expect(maxQuantityFor(null)).toBe(1);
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
  it("puts the primary image first, then the admin order", () => {
    expect(orderedImages(productDetail().images).map((image) => image.id)).toEqual(["img-1", "img-2"]);
  });

  it("asks for best sellers in the first category, or the brand when there is none", () => {
    expect(relatedProductsQuery(productDetail())).toEqual({ page: 1, limit: 5, sort: "popularity", category: "cleansers" });
    expect(relatedProductsQuery(productDetail({ categories: [] }))).toEqual({ page: 1, limit: 5, sort: "popularity", brand: "cerave" });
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
