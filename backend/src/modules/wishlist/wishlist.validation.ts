import { z } from 'zod';

const productIdField = z
  .string({ message: 'Product ID is required' })
  .trim()
  .pipe(z.uuid({ message: 'Product ID must be a valid UUID' }));

export const addWishlistItemSchema = z.object({
  productId: productIdField,
});

export type AddWishlistItemBodyInput = z.infer<typeof addWishlistItemSchema>;

export const productIdParamSchema = z.object({
  productId: productIdField,
});

export type ProductIdParamInput = z.infer<typeof productIdParamSchema>;
