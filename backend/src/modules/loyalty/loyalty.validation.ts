import { z } from 'zod';

import { LoyaltyTransactionType } from '../../generated/prisma/enums.js';

const page = z.coerce.number().int().min(1, 'Page must be at least 1').default(1);
const limit = z.coerce.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20);
const search = z
  .string()
  .trim()
  .max(100, 'Search cannot exceed 100 characters')
  .optional()
  .transform((value) => value || undefined);

export const loyaltyHistoryQuerySchema = z.object({ page, limit });

export const adminLoyaltyCustomerListQuerySchema = z.object({ page, limit, search });

export const adminLoyaltyTransactionListQuerySchema = z
  .object({
    page,
    limit,
    search,
    userId: z.uuid({ message: 'userId must be a valid user ID' }).optional(),
    type: z.enum(LoyaltyTransactionType, { message: 'type must be EARN, REDEEM or REVERSAL' }).optional(),
    from: z.coerce.date({ message: 'From must be a valid date' }).optional(),
    to: z.coerce.date({ message: 'To must be a valid date' }).optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'From must be before or equal to To',
    path: ['from'],
  });

export const loyaltyUserIdParamSchema = z.object({
  userId: z
    .string({ message: 'User ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'User ID must be a valid UUID' })),
});

export type LoyaltyHistoryQuery = z.infer<typeof loyaltyHistoryQuerySchema>;
export type AdminLoyaltyCustomerListQuery = z.infer<typeof adminLoyaltyCustomerListQuerySchema>;
export type AdminLoyaltyTransactionListQuery = z.infer<typeof adminLoyaltyTransactionListQuerySchema>;
export type LoyaltyUserIdParam = z.infer<typeof loyaltyUserIdParamSchema>;
