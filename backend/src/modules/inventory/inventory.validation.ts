import { z } from 'zod';

import { InventoryMovementType } from '../../generated/prisma/enums.js';

export const MAX_STOCK_QUANTITY_CHANGE = 1_000_000;

export const variantIdParamSchema = z.object({
  variantId: z
    .string({ message: 'Variant ID is required' })
    .trim()
    .pipe(z.uuid({ message: 'Variant ID must be a valid UUID' })),
});

export type VariantIdParamInput = z.infer<typeof variantIdParamSchema>;

export const stockAdjustmentSchema = z
  .object({
    quantity: z
      .number({ message: 'Quantity must be a number' })
      .int('Quantity must be an integer')
      .refine((value) => value !== 0, 'Quantity cannot be zero')
      .refine(
        (value) => Math.abs(value) <= MAX_STOCK_QUANTITY_CHANGE,
        `Quantity cannot exceed ${MAX_STOCK_QUANTITY_CHANGE} units per operation`,
      ),
    movementType: z.enum(
      [InventoryMovementType.RESTOCK, InventoryMovementType.ADJUSTMENT, InventoryMovementType.RETURN],
      { message: 'Movement type must be one of: RESTOCK, ADJUSTMENT, RETURN' },
    ),
    note: z
      .string({ message: 'Note must be a string' })
      .trim()
      .min(1, 'Note cannot be empty')
      .max(255, 'Note cannot exceed 255 characters')
      .optional(),
  })
  .refine((data) => data.movementType === InventoryMovementType.ADJUSTMENT || data.quantity > 0, {
    message: 'Quantity must be positive for RESTOCK and RETURN movements',
    path: ['quantity'],
  });

export type StockAdjustmentBodyInput = z.infer<typeof stockAdjustmentSchema>;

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
