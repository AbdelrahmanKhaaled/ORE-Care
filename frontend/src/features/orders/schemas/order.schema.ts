import { z } from "zod";
import { MANAGED_ORDER_STATUSES } from "../utils/order-status";

export const ORDER_SEARCH_MAX = 100;
export const ORDER_NOTE_MAX = 255;

const DATE_INPUT = /^\d{4}-\d{2}-\d{2}$/;

const dateInputSchema = z
  .string()
  .refine((v) => v === "" || (DATE_INPUT.test(v) && !Number.isNaN(Date.parse(v))), "Enter a valid date");

export const orderFiltersSchema = z
  .object({
    search: z.string().trim().max(ORDER_SEARCH_MAX, `Search cannot exceed ${ORDER_SEARCH_MAX} characters`),
    status: z.union([z.enum(MANAGED_ORDER_STATUSES), z.literal("")]),
    from: dateInputSchema,
    to: dateInputSchema,
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ["to"],
    message: "End date must be on or after the start date",
  });

export const orderStatusNoteSchema = z.object({
  note: z.string().trim().max(ORDER_NOTE_MAX, `Note cannot exceed ${ORDER_NOTE_MAX} characters`),
});

export type OrderStatusNoteValues = z.infer<typeof orderStatusNoteSchema>;
