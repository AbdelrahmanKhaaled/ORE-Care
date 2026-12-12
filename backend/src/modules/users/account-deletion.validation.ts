import { z } from 'zod';

import { AccountDeletionStatus } from '../../generated/prisma/enums.js';

const reason = (label: string, max: number) =>
  z.string({ message: `${label} must be a string` }).trim().min(1, `${label} cannot be empty`).max(max, `${label} cannot exceed ${max} characters`);

/** Bodies are strict-ish: unknown keys (e.g. a client-supplied userId) are ignored by zod's default object parsing. */
export const cancelDeletionBodySchema = z.object({ reason: reason('Reason', 500).optional() });
export type CancelDeletionInput = z.infer<typeof cancelDeletionBodySchema>;

export const approveDeletionBodySchema = z.object({ note: reason('Note', 500).optional() });
export type ApproveDeletionInput = z.infer<typeof approveDeletionBodySchema>;

export const rejectDeletionBodySchema = z.object({ reason: reason('Reason', 500) });
export type RejectDeletionInput = z.infer<typeof rejectDeletionBodySchema>;

export const deletionRequestIdParamSchema = z.object({
  id: z.string({ message: 'ID is required' }).trim().pipe(z.uuid({ message: 'ID must be a valid UUID' })),
});
export type DeletionRequestIdParam = z.infer<typeof deletionRequestIdParamSchema>;

export const deletionRequestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20),
  status: z.enum(Object.values(AccountDeletionStatus) as [AccountDeletionStatus, ...AccountDeletionStatus[]]).optional(),
});
export type DeletionRequestListQuery = z.infer<typeof deletionRequestListQuerySchema>;
