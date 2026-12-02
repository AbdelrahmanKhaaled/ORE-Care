import { z } from 'zod';

export const productIdParamSchema = z.object({
  productId: z
    .string({ message: 'Product ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'Product ID must be a valid UUID' })),
});

export type ProductIdParamInput = z.infer<typeof productIdParamSchema>;

export const movementListQuerySchema = z.object({
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1')
    .max(100, 'Limit cannot exceed 100')
    .default(20),
});

export type MovementListQueryInput = z.infer<typeof movementListQuerySchema>;
