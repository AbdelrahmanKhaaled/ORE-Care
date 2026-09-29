import { z } from 'zod';

/** Upper bound per cart line; well below the `SmallInt` column limit. */
export const MAX_CART_ITEM_QUANTITY = 99;

const uuidField = (label: string) =>
  z
    .string({ message: `${label} is required` })
    .trim()
    .pipe(z.uuid({ message: `${label} must be a valid UUID` }));

const quantityField = (min: number) =>
  z
    .number({ message: 'Quantity must be a number' })
    .int('Quantity must be an integer')
    .min(min, min === 0 ? 'Quantity cannot be negative' : 'Quantity must be at least 1')
    .max(MAX_CART_ITEM_QUANTITY, `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY}`);

export const addCartItemSchema = z.object({
  variantId: uuidField('Variant ID'),
  quantity: quantityField(1),
});

export type AddCartItemBodyInput = z.infer<typeof addCartItemSchema>;

export const updateCartItemSchema = z.object({
  quantity: quantityField(0),
});

export type UpdateCartItemBodyInput = z.infer<typeof updateCartItemSchema>;

export const cartItemIdParamSchema = z.object({
  id: uuidField('Cart item ID'),
});

export type CartItemIdParamInput = z.infer<typeof cartItemIdParamSchema>;
