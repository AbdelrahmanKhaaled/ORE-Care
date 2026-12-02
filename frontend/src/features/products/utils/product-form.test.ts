import { describe, expect, it } from "vitest";
import type { ProductDetail } from "@/types/admin";
import { productEnrichmentSchema } from "../schemas/product-enrichment.schema";
import { addTags, productToEnrichmentValues, toEnrichmentPayload } from "./product-form";

const product = {
  id: "0190a000-0000-7000-8000-0000000000p1",
  isFeatured: true,
  keyIngredient: "Niacinamide",
  howToUse: null,
  ingredients: "Aqua, Glycerin",
  tags: [{ id: "t1", name: "Vegan", slug: "vegan" }],
  skinTypes: [{ id: "st1", code: "OILY", name: "Oily" }],
  skinConcerns: [],
  beautyGoals: [{ id: "bg1", code: "GLOW", name: "Glow" }],
} as unknown as ProductDetail;

const ALLOWED_KEYS = [
  "beautyGoalIds",
  "howToUse",
  "ingredients",
  "isFeatured",
  "keyIngredient",
  "skinConcernIds",
  "skinTypeIds",
  "tags",
];

describe("product enrichment form", () => {
  it("maps a product to form values", () => {
    expect(productToEnrichmentValues(product)).toEqual({
      isFeatured: true,
      keyIngredient: "Niacinamide",
      howToUse: "",
      ingredients: "Aqua, Glycerin",
      tags: ["Vegan"],
      skinTypeIds: ["st1"],
      skinConcernIds: [],
      beautyGoalIds: ["bg1"],
    });
  });

  it("sends only the enrichment keys the backend accepts, with blanks as null", () => {
    const payload = toEnrichmentPayload({ ...productToEnrichmentValues(product), keyIngredient: "  ", howToUse: " Apply daily " });
    expect(Object.keys(payload).sort()).toEqual(ALLOWED_KEYS);
    expect(payload.keyIngredient).toBeNull();
    expect(payload.howToUse).toBe("Apply daily");
    for (const erpField of ["name", "sku", "barcode", "price", "brandId", "categoryIds", "images", "status", "variants"]) {
      expect(payload).not.toHaveProperty(erpField);
    }
  });

  it("adds comma-separated tags without blanks or case-insensitive duplicates", () => {
    expect(addTags(["Vegan"], " vegan, Fragrance free ,, Cruelty   free")).toEqual(["Vegan", "Fragrance free", "Cruelty free"]);
  });

  it("validates the backend limits", () => {
    const valid = productToEnrichmentValues(product);
    expect(productEnrichmentSchema.safeParse(valid).success).toBe(true);
    expect(productEnrichmentSchema.safeParse({ ...valid, keyIngredient: "x".repeat(101) }).success).toBe(false);
    expect(productEnrichmentSchema.safeParse({ ...valid, tags: ["A", "a"] }).success).toBe(false);
    expect(productEnrichmentSchema.safeParse({ ...valid, tags: Array.from({ length: 31 }, (_, i) => `t${i}`) }).success).toBe(false);
  });
});
