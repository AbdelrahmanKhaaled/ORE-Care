import { z } from "zod";

/** Mirrors the backend `updateProductSchema` limits (local enrichment only). */
export const MAX_TAGS = 30;
export const MAX_TAG_LENGTH = 60;
export const MAX_TARGETING = 20;

const idList = (label: string) =>
  z.array(z.string()).max(MAX_TARGETING, `Select no more than ${MAX_TARGETING} ${label}`);

export const productEnrichmentSchema = z.object({
  isFeatured: z.boolean(),
  keyIngredient: z.string().trim().max(100, "Key ingredient cannot exceed 100 characters"),
  howToUse: z.string().trim().max(20_000, "How to use cannot exceed 20,000 characters"),
  ingredients: z.string().trim().max(20_000, "Ingredients cannot exceed 20,000 characters"),
  tags: z
    .array(z.string().trim().min(1).max(MAX_TAG_LENGTH, `A tag cannot exceed ${MAX_TAG_LENGTH} characters`))
    .max(MAX_TAGS, `No more than ${MAX_TAGS} tags are allowed`)
    .refine((tags) => new Set(tags.map((tag) => tag.toLowerCase())).size === tags.length, "Tags must not contain duplicates"),
  skinTypeIds: idList("skin types"),
  skinConcernIds: idList("skin concerns"),
  beautyGoalIds: idList("beauty goals"),
});
