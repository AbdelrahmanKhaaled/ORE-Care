import { z } from "zod";

export const REVIEW_SEARCH_MAX = 100;
export const REVIEW_STATUSES = ["PUBLISHED", "HIDDEN"] as const;
export const RATING_VALUES = ["5", "4", "3", "2", "1"] as const;

export const reviewFiltersSchema = z.object({
  search: z.string().trim().max(REVIEW_SEARCH_MAX, `Search cannot exceed ${REVIEW_SEARCH_MAX} characters`),
  status: z.union([z.enum(REVIEW_STATUSES), z.literal("")]),
  rating: z.union([z.enum(RATING_VALUES), z.literal("")]),
});

export const reviewStatusSchema = z.object({
  status: z.enum(REVIEW_STATUSES),
});
