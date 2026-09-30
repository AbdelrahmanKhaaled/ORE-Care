import { z } from "zod";
import { optionalImageUrlSchema } from "@/lib/image-url";
import { SLUG_PATTERN } from "@/lib/slug";

export const BRAND_SLUG_MAX = 120;
export const MAX_SORT_ORDER = 100_000;

export const brandFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),
  slug: z
    .string()
    .trim()
    .max(BRAND_SLUG_MAX, `Slug cannot exceed ${BRAND_SLUG_MAX} characters`)
    .refine((v) => v === "" || SLUG_PATTERN.test(v), "Use lowercase letters, numbers and single hyphens"),
  tagline: z.string().trim().max(255, "Tagline cannot exceed 255 characters"),
  description: z.string().trim().max(5_000, "Description cannot exceed 5,000 characters"),
  logoUrl: optionalImageUrlSchema,
  bannerUrl: optionalImageUrlSchema,
  isActive: z.boolean(),
  sortOrder: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v), "Display order must be a whole number of 0 or more")
    .refine((v) => Number(v) <= MAX_SORT_ORDER, `Display order cannot exceed ${MAX_SORT_ORDER.toLocaleString()}`),
});
