import { z } from "zod";
import { optionalImageUrlSchema } from "@/lib/image-url";
import { SLUG_PATTERN } from "@/lib/slug";

export const CATEGORY_SLUG_MAX = 120;
export const MAX_SORT_ORDER = 100_000;

export const categoryFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),
  slug: z
    .string()
    .trim()
    .max(CATEGORY_SLUG_MAX, `Slug cannot exceed ${CATEGORY_SLUG_MAX} characters`)
    .refine((v) => v === "" || SLUG_PATTERN.test(v), "Use lowercase letters, numbers and single hyphens"),
  description: z.string().trim().max(500, "Description cannot exceed 500 characters"),
  imageUrl: optionalImageUrlSchema,
  /** Empty string places the category at the top level. */
  parentId: z.string(),
  isActive: z.boolean(),
  sortOrder: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v), "Display order must be a whole number of 0 or more")
    .refine((v) => Number(v) <= MAX_SORT_ORDER, `Display order cannot exceed ${MAX_SORT_ORDER.toLocaleString()}`),
});

export const INVALID_PARENT_MESSAGE = "A category cannot be placed under itself or one of its sub-categories";

/**
 * Hierarchy rule: a category cannot be moved under itself or any of its descendants.
 * Checked at submit time because the category tree loads after the form mounts.
 */
export function validateCategoryParent(parentId: string, invalidParentIds: ReadonlySet<string>): string | null {
  return parentId && invalidParentIds.has(parentId) ? INVALID_PARENT_MESSAGE : null;
}
