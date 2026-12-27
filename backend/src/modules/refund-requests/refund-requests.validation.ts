import { z } from 'zod';

import { RefundPayoutMethod, RefundRequestStatus, ReturnReason } from '../../generated/prisma/enums.js';

const text = (label: string, max: number, min = 1) =>
  z.string({ message: `${label} must be a string` }).trim().min(min, `${label} must be at least ${min} characters`).max(max, `${label} cannot exceed ${max} characters`);

const uuid = (label: string) => z.string({ message: `${label} is required` }).trim().pipe(z.uuid({ message: `${label} must be a valid UUID` }));

export const MAX_REFUND_ITEMS = 50;
/** Customer-facing administrator notes are capped so a notification (template text + note) always fits its 500 characters. */
export const REFUND_NOTE_MAX = 255;

const reasonCodes = Object.values(ReturnReason) as [ReturnReason, ...ReturnReason[]];

/** Customer request: items + quantities + reason. Strict: amounts, status, userId... are rejected, never trusted. */
export const createRefundRequestSchema = z
  .object({
    items: z
      .array(z.object({ orderItemId: uuid('Order item ID'), quantity: z.number({ message: 'Quantity must be a number' }).int('Quantity must be a whole number').min(1, 'Quantity must be at least 1').max(1000, 'Quantity is too large') }).strict())
      .min(1, 'Select at least one item')
      .max(MAX_REFUND_ITEMS, `A refund request cannot exceed ${MAX_REFUND_ITEMS} lines`),
    reasonCode: z.enum(reasonCodes, { message: `Reason code must be one of: ${reasonCodes.join(', ')}` }).optional(),
    reason: text('Reason', 1000, 3),
  })
  .strict()
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.items.forEach((item, index) => {
      const id = item.orderItemId.toLowerCase();
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path: ['items', index, 'orderItemId'], message: 'Each order item can only appear once' });
      seen.add(id);
    });
  });
export type CreateRefundRequestInput = z.infer<typeof createRefundRequestSchema>;

const amount = z
  .number({ message: 'Amount must be a number' })
  .positive('Amount must be greater than zero')
  .max(10_000_000, 'Amount is too large')
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Amount cannot have more than two decimals');

export const refundRequestReviewSchema = z
  .object({
    status: z.enum(['APPROVED', 'REJECTED']),
    /** Customer-facing note, sent in the notification and shown in the customer's refund timeline. */
    note: text('Note', REFUND_NOTE_MAX).optional(),
    /** Approve less (or, for a fee refund decided by the business, more) than requested; never above what remains of the paid amount. */
    approvedAmount: amount.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === 'REJECTED' && !data.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'A reason (note) is required to reject a refund request' });
    if (data.status === 'REJECTED' && data.approvedAmount !== undefined) ctx.addIssue({ code: 'custom', path: ['approvedAmount'], message: 'approvedAmount applies to approval only' });
  });
export type RefundRequestReviewInput = z.infer<typeof refundRequestReviewSchema>;

export const refundRequestProcessSchema = z.object({ note: text('Note', REFUND_NOTE_MAX).optional() }).strict().default({});
export type RefundRequestProcessInput = z.infer<typeof refundRequestProcessSchema>;

export const refundRequestResultSchema = z
  .object({
    outcome: z.enum(['REFUNDED', 'FAILED', 'UNKNOWN']),
    /** Bank-transfer / wallet transaction id; required for REFUNDED (evidence that the money moved). */
    payoutReference: text('Payout reference', 191).optional(),
    /** Must be `true` to record REFUNDED: the administrator attests the money was really transferred (evidence = payoutReference). */
    confirmPayoutCompleted: z.boolean().optional(),
    /** Internal description of a failure; never shown to the customer. */
    error: text('Error', 500).optional(),
    /** Customer-facing note for this step. */
    note: text('Note', REFUND_NOTE_MAX).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.outcome === 'REFUNDED' && !data.payoutReference) ctx.addIssue({ code: 'custom', path: ['payoutReference'], message: 'A payout reference is required to record a completed refund' });
    if (data.outcome === 'REFUNDED' && data.confirmPayoutCompleted !== true) ctx.addIssue({ code: 'custom', path: ['confirmPayoutCompleted'], message: 'Confirm that the payout was actually completed (confirmPayoutCompleted: true)' });
    if (data.outcome !== 'REFUNDED' && data.confirmPayoutCompleted !== undefined) ctx.addIssue({ code: 'custom', path: ['confirmPayoutCompleted'], message: 'confirmPayoutCompleted applies to REFUNDED only' });
    if (data.outcome !== 'REFUNDED' && !data.error) ctx.addIssue({ code: 'custom', path: ['error'], message: 'A description is required to record a failed or unknown payout outcome' });
    if (data.outcome !== 'REFUNDED' && data.payoutReference) ctx.addIssue({ code: 'custom', path: ['payoutReference'], message: 'A payout reference belongs to a completed refund only' });
  });
export type RefundRequestResultInput = z.infer<typeof refundRequestResultSchema>;

export const refundRequestPayoutSchema = z
  .object({
    payoutMethod: z.enum(Object.values(RefundPayoutMethod) as [RefundPayoutMethod, ...RefundPayoutMethod[]], { message: 'Payout method must be IBAN or EWALLET' }),
    destination: z
      .string({ message: 'Destination must be a string' })
      .trim()
      .min(6, 'Destination is too short')
      .max(64, 'Destination is too long')
      // eslint-disable-next-line no-control-regex
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Destination contains invalid characters'),
  })
  .strict();
export type RefundRequestPayoutInput = z.infer<typeof refundRequestPayoutSchema>;

export const refundRequestIdsParamSchema = z.object({ id: uuid('Order ID'), requestId: uuid('Refund request ID') });
export const refundRequestIdParamSchema = z.object({ id: uuid('Refund request ID') });

export const refundRequestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(Object.values(RefundRequestStatus) as [RefundRequestStatus, ...RefundRequestStatus[]]).optional(),
  orderId: uuid('Order ID').optional(),
  requestType: z.enum(['REFUND', 'EXCHANGE', 'CANCELLATION']).optional(),
  /** true: the manual-review queue (unresolved / exceptional policy points). */
  reviewRequired: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
});
export type RefundRequestListQuery = z.infer<typeof refundRequestListQuerySchema>;
