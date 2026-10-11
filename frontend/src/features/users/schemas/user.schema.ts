import { z } from "zod";

export const USER_SEARCH_MAX = 100;

export const USER_ROLE_FILTERS = ["CUSTOMER", "STAFF", "ADMIN", "SUPER_ADMIN"] as const;
/** Role choices offered on the admins tab. */
export const STAFF_ROLE_FILTERS = ["STAFF", "ADMIN", "SUPER_ADMIN"] as const;
export const USER_STATUSES = ["ACTIVE", "SUSPENDED"] as const;

export const userFiltersSchema = z.object({
  search: z.string().trim().max(USER_SEARCH_MAX, `Search cannot exceed ${USER_SEARCH_MAX} characters`),
  role: z.enum(USER_ROLE_FILTERS),
  status: z.union([z.enum(USER_STATUSES), z.literal("")]),
});

export const userStatusSchema = z.object({
  status: z.enum(USER_STATUSES),
});

/** Route ids are checked before fetching so a malformed link shows "not found" instead of a 422. */
export const userIdSchema = z.uuid();
