import { z } from "zod";

export const LOYALTY_SEARCH_MAX = 100;
export const LOYALTY_TYPES = ["EARN", "REDEEM", "REVERSAL"] as const;

const isoDay = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use a valid date")
  .refine((value) => !value || !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Use a valid date");

const search = z.string().trim().max(LOYALTY_SEARCH_MAX, `Search cannot exceed ${LOYALTY_SEARCH_MAX} characters`);

/** Mirrors the backend list query rules so invalid filters never reach the API. */
export const loyaltyTransactionFiltersSchema = z
  .object({
    search,
    type: z.union([z.enum(LOYALTY_TYPES), z.literal("")]),
    from: isoDay,
    to: isoDay,
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "The start date must be on or before the end date",
    path: ["from"],
  });

export const loyaltyCustomerSearchSchema = search;

export const loyaltyUserIdSchema = z.uuid();
