import { z } from "zod";

export const AUDIT_SEARCH_MAX = 100;

const isoDay = z
  .string()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Use a valid date")
  .refine((value) => !value || !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), "Use a valid date");

const upperCode = z.string().regex(/^([A-Z][A-Z0-9_]*)?$/, "Invalid filter value");

/** Mirrors the backend audit list query rules so invalid filters never reach the API. */
export const auditFiltersSchema = z
  .object({
    search: z.string().trim().max(AUDIT_SEARCH_MAX, `Search cannot exceed ${AUDIT_SEARCH_MAX} characters`),
    module: upperCode,
    action: upperCode,
    actor: z.union([z.literal(""), z.uuid("Invalid actor")]),
    from: isoDay,
    to: isoDay,
  })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    message: "The start date must be on or before the end date",
    path: ["from"],
  });
