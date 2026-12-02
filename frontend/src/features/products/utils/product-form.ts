import type { ProductEnrichmentInput } from "@/services/api/products.api";
import type { ProductDetail } from "@/types/admin";
import { MAX_TAG_LENGTH } from "../schemas/product-enrichment.schema";
import type { ProductEnrichmentValues } from "../types/product.types";

export function productToEnrichmentValues(product: ProductDetail): ProductEnrichmentValues {
  return {
    isFeatured: product.isFeatured,
    keyIngredient: product.keyIngredient ?? "",
    howToUse: product.howToUse ?? "",
    ingredients: product.ingredients ?? "",
    tags: product.tags.map((tag) => tag.name),
    skinTypeIds: product.skinTypes.map((item) => item.id),
    skinConcernIds: product.skinConcerns.map((item) => item.id),
    beautyGoalIds: product.beautyGoals.map((item) => item.id),
  };
}

const orNull = (value: string) => (value.trim() === "" ? null : value.trim());

/** Only the enrichment keys the backend accepts; ERP-owned fields are never sent. */
export function toEnrichmentPayload(values: ProductEnrichmentValues): ProductEnrichmentInput {
  return {
    isFeatured: values.isFeatured,
    keyIngredient: orNull(values.keyIngredient),
    howToUse: orNull(values.howToUse),
    ingredients: orNull(values.ingredients),
    tags: values.tags.map((tag) => tag.trim()).filter(Boolean),
    skinTypeIds: values.skinTypeIds,
    skinConcernIds: values.skinConcernIds,
    beautyGoalIds: values.beautyGoalIds,
  };
}

/**
 * Adds the comma-separated tags typed by the admin to the current list, skipping
 * blanks and case-insensitive duplicates.
 */
export function addTags(current: string[], input: string): string[] {
  const next = [...current];
  const seen = new Set(current.map((tag) => tag.toLowerCase()));
  for (const raw of input.split(",")) {
    const tag = raw.trim().replace(/\s+/g, " ").slice(0, MAX_TAG_LENGTH);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    next.push(tag);
  }
  return next;
}
