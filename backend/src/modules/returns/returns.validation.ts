import { z } from 'zod';

import { RefundPayoutMethod, ReturnRequestStatus, RefundStatus } from '../../generated/prisma/enums.js';
import { RETURN_REASON_CODES, RETURN_RESOLUTIONS } from './returns.policy.js';

const text = (label: string, max: number, min = 1) =>
  z.string({ message: `${label} must be a string` }).trim().min(min, `${label} must be at least ${min} characters`).max(max, `${label} cannot exceed ${max} characters`);

/** Customer return request. Strict: userId, status, amount, payment method etc. are rejected, not ignored. */
export const createReturnSchema = z
  .object({
    reasonCode: z.enum(RETURN_REASON_CODES, { message: `Reason code must be one of: ${RETURN_REASON_CODES.join(', ')}` }),
    resolution: z.enum(RETURN_RESOLUTIONS, { message: `Resolution must be one of: ${RETURN_RESOLUTIONS.join(', ')}` }).default('REFUND'),
    reason: text('Reason', 2000, 3),
  })
  .strict();
export type CreateReturnInput = z.infer<typeof createReturnSchema>;

export const returnReviewSchema = z
  .object({
    status: z.enum(['APPROVED', 'REJECTED']),
    note: text('Note', 500).optional(),
    /** Administrator confirms the policy points of the request (1.2 personal-care exclusion) before approving. */
    policyConfirmed: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.status === 'REJECTED' && !data.note) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'A reason (note) is required to reject a return request' });
    }
    if (data.status === 'REJECTED' && data.policyConfirmed !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['policyConfirmed'], message: 'policyConfirmed applies to approval only' });
    }
  });
export type ReturnReviewInput = z.infer<typeof returnReviewSchema>;

export const returnProgressSchema = z
  .object({
    status: z.enum(['RETURN_IN_PROGRESS', 'RETURNED', 'COMPLETED']),
    note: text('Note', 500).optional(),
    /** Only with RETURNED: whether the goods may be resold. Recorded, never applied to stock (no ERP restock contract). */
    restock: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.restock !== undefined && data.status !== 'RETURNED') {
      ctx.addIssue({ code: 'custom', path: ['restock'], message: 'restock applies to RETURNED only' });
    }
  });
export type ReturnProgressInput = z.infer<typeof returnProgressSchema>;

/** Admin-entered refund amount (the policy defines no calculation): SAR with at most two decimals. */
export const createRefundSchema = z
  .object({
    amount: z.number({ message: 'Amount must be a number' }).positive('Amount must be greater than zero').max(10_000_000, 'Amount is too large')
      .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Amount cannot have more than two decimals'),
    note: text('Note', 255).optional(),
  })
  .strict();
export type CreateRefundInput = z.infer<typeof createRefundSchema>;

/** Customer payout details. Only generic bounds: the policy leaves the IBAN / e-wallet choice and format open. */
export const payoutDetailsSchema = z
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
export type PayoutDetailsInput = z.infer<typeof payoutDetailsSchema>;

export const refundResultSchema = z
  .object({
    outcome: z.enum(['SUCCEEDED', 'FAILED', 'UNKNOWN']),
    /** Manual payout reference (bank transfer / wallet transaction id); required for SUCCEEDED. */
    payoutReference: text('Payout reference', 191).optional(),
    error: text('Error', 500).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.outcome === 'SUCCEEDED' && !data.payoutReference) {
      ctx.addIssue({ code: 'custom', path: ['payoutReference'], message: 'A payout reference is required to record a successful refund' });
    }
    if (data.outcome !== 'SUCCEEDED' && !data.error) {
      ctx.addIssue({ code: 'custom', path: ['error'], message: 'A description is required to record a failed or unknown payout outcome' });
    }
    if (data.outcome !== 'SUCCEEDED' && data.payoutReference) {
      ctx.addIssue({ code: 'custom', path: ['payoutReference'], message: 'A payout reference belongs to a successful payout only' });
    }
  });
export type RefundResultInput = z.infer<typeof refundResultSchema>;

const page = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
export const returnListQuerySchema = z.object({
  ...page,
  status: z.enum(Object.values(ReturnRequestStatus) as [ReturnRequestStatus, ...ReturnRequestStatus[]]).optional(),
});
export type ReturnListQuery = z.infer<typeof returnListQuerySchema>;
export const refundListQuerySchema = z.object({
  ...page,
  status: z.enum(Object.values(RefundStatus) as [RefundStatus, ...RefundStatus[]]).optional(),
});
export type RefundListQuery = z.infer<typeof refundListQuerySchema>;
