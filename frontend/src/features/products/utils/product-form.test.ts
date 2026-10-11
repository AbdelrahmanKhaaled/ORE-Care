import { describe, expect, it } from "vitest";
import {
  calculateDiscountPreview,
  emptyVariant,
  productToFormValues,
  toDatetimeLocalValue,
} from "./product-form";
import { variantFormSchema } from "../schemas/product.schema";
import type { ProductDetail } from "@/types/admin";

describe("Product Variant Discounts", () => {
  it("calculates percentage discount preview correctly", () => {
    const preview = calculateDiscountPreview("200.00", "PERCENTAGE", "20");
    expect(preview).not.toBeNull();
    expect(preview?.basePrice).toBe(200);
    expect(preview?.discountAmount).toBe(40);
    expect(preview?.finalPrice).toBe(160);
    expect(preview?.percentageSaved).toBe(20);
  });

  it("calculates fixed amount discount preview correctly", () => {
    const preview = calculateDiscountPreview("250.00", "FIXED_AMOUNT", "50");
    expect(preview).not.toBeNull();
    expect(preview?.basePrice).toBe(250);
    expect(preview?.discountAmount).toBe(50);
    expect(preview?.finalPrice).toBe(200);
    expect(preview?.percentageSaved).toBe(20);
  });

  it("rejects invalid discount calculations", () => {
    expect(calculateDiscountPreview("100", "PERCENTAGE", "100")).toBeNull();
    expect(calculateDiscountPreview("100", "PERCENTAGE", "120")).toBeNull();
    expect(calculateDiscountPreview("100", "FIXED_AMOUNT", "100")).toBeNull();
    expect(calculateDiscountPreview("100", "FIXED_AMOUNT", "150")).toBeNull();
    expect(calculateDiscountPreview("0", "PERCENTAGE", "10")).toBeNull();
  });

  it("formats dates for datetime-local input", () => {
    expect(toDatetimeLocalValue(null)).toBe("");
    expect(toDatetimeLocalValue(undefined)).toBe("");
    const date = new Date(2026, 9, 15, 14, 30); // 2026-10-15 14:30
    const str = toDatetimeLocalValue(date.toISOString());
    expect(str).toContain("2026-10-15T");
  });

  it("validates variant schema when discount is enabled", () => {
    const valid = variantFormSchema.safeParse({
      sku: "TEST-SKU-1",
      sizeValue: "50",
      sizeUnit: "ML",
      price: "200.00",
      hasDiscount: true,
      discountType: "PERCENTAGE",
      discountValue: "25",
      discountStartDate: "2026-10-10T10:00",
      discountEndDate: "2026-10-20T10:00",
      stock: "10",
      isActive: true,
    });
    expect(valid.success).toBe(true);

    const invalidPercentage = variantFormSchema.safeParse({
      sku: "TEST-SKU-2",
      sizeValue: "50",
      sizeUnit: "ML",
      price: "200.00",
      hasDiscount: true,
      discountType: "PERCENTAGE",
      discountValue: "105",
      discountStartDate: "",
      discountEndDate: "",
      stock: "10",
      isActive: true,
    });
    expect(invalidPercentage.success).toBe(false);

    const invalidFixed = variantFormSchema.safeParse({
      sku: "TEST-SKU-3",
      sizeValue: "50",
      sizeUnit: "ML",
      price: "100.00",
      hasDiscount: true,
      discountType: "FIXED_AMOUNT",
      discountValue: "120.00",
      discountStartDate: "",
      discountEndDate: "",
      stock: "10",
      isActive: true,
    });
    expect(invalidFixed.success).toBe(false);

    const invalidDates = variantFormSchema.safeParse({
      sku: "TEST-SKU-4",
      sizeValue: "50",
      sizeUnit: "ML",
      price: "100.00",
      hasDiscount: true,
      discountType: "PERCENTAGE",
      discountValue: "10",
      discountStartDate: "2026-10-20T10:00",
      discountEndDate: "2026-10-10T10:00",
      stock: "10",
      isActive: true,
    });
    expect(invalidDates.success).toBe(false);
  });

  it("populates existing discounted variant into form values properly", () => {
    const mockProduct = {
      id: "prod-1",
      name: "Test Serum",
      slug: "test-serum",
      status: "ACTIVE",
      isFeatured: false,
      brand: { id: "brand-1", name: "Brand" },
      primaryImage: null,
      variantCount: 1,
      skus: ["SERUM-50"],
      categories: [],
      minPrice: 160,
      shortDescription: null,
      description: null,
      keyIngredient: null,
      howToUse: null,
      ingredients: null,
      skinTypes: [],
      skinConcerns: [],
      beautyGoals: [],
      images: [],
      variants: [
        {
          id: "var-1",
          sku: "SERUM-50",
          sizeValue: 50,
          sizeUnit: "ML",
          price: 160,
          compareAtPrice: 200,
          discountType: "PERCENTAGE",
          discountValue: 20,
          discountStartDate: "2026-10-01T00:00:00.000Z",
          discountEndDate: "2026-10-31T23:59:59.000Z",
          isActive: true,
          quantityOnHand: 25,
        },
      ],
    };

    const formValues = productToFormValues(mockProduct as unknown as ProductDetail);
    const variantForm = formValues.variants[0];
    expect(variantForm).toBeDefined();
    // Base price in form should be the compareAtPrice (original price)
    expect(variantForm?.price).toBe("200");
    expect(variantForm?.hasDiscount).toBe(true);
    expect(variantForm?.discountType).toBe("PERCENTAGE");
    expect(variantForm?.discountValue).toBe("20");
    expect(variantForm?.discountStartDate).not.toBe("");
    expect(variantForm?.discountEndDate).not.toBe("");
  });
});
