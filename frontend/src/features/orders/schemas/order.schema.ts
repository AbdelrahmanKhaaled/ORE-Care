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
  /** Only used (and then required) when cancelling: the backend refuses a cancellation without a supported reason code. */
  reasonCode: z.string().optional(),
});

export type OrderStatusNoteValues = z.infer<typeof orderStatusNoteSchema>;

/** Cancellation: a supported reason is mandatory; a reason flagged `requiresNote` also needs a meaningful note. */
export function cancellationSchema(requiresNote: (code: string) => boolean) {
  return orderStatusNoteSchema.superRefine((values, ctx) => {
    if (!values.reasonCode) {
      ctx.addIssue({ code: "custom", path: ["reasonCode"], message: "Select a cancellation reason" });
      return;
    }
    if (requiresNote(values.reasonCode) && values.note.trim().length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Describe the reason (at least 5 characters)" });
    }
  });
}
