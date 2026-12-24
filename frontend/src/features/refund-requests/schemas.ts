import { z } from "zod";

export const REFUND_NOTE_MAX = 255;
export const REFUND_ERROR_MAX = 1000;
export const REFUND_REFERENCE_MAX = 255;

const note = z.string().trim().max(REFUND_NOTE_MAX, `Note cannot exceed ${REFUND_NOTE_MAX} characters`);

export const approveRefundSchema = z.object({
  note,
  approvedAmount: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0), "Enter an amount greater than 0 (max 2 decimals)"),
});

export const rejectRefundSchema = z.object({
  note: note.min(1, "A note is required when rejecting — the customer will see it"),
});

export const processRefundSchema = z.object({ note });

export const refundResultSchema = z
  .object({
    outcome: z.enum(["REFUNDED", "FAILED", "UNKNOWN"]),
    payoutReference: z.string().trim().max(REFUND_REFERENCE_MAX),
    confirmPayoutCompleted: z.boolean(),
    error: z.string().trim().max(REFUND_ERROR_MAX),
    note,
  })
  .superRefine((value, ctx) => {
    if (value.outcome === "REFUNDED" && !value.payoutReference) {
      ctx.addIssue({ code: "custom", path: ["payoutReference"], message: "A payout reference (transfer number) is required as evidence" });
    }
    if (value.outcome === "REFUNDED" && !value.confirmPayoutCompleted) {
      ctx.addIssue({ code: "custom", path: ["confirmPayoutCompleted"], message: "Confirm that the transfer was really completed" });
    }
    if (value.outcome !== "REFUNDED" && !value.error) {
      ctx.addIssue({ code: "custom", path: ["error"], message: "Describe what went wrong (internal, not shown to the customer)" });
    }
  });
