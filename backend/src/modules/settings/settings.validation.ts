import { z } from 'zod';

/** Same as orders.delivery_fee DECIMAL(12,2). */
const MAX_AMOUNT = 9_999_999_999.99;

const twoDecimals = (value: number) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

/** JSON numbers only: strings, booleans and null are rejected, as are NaN / Infinity. */
const amount = (label: string) =>
  z
    .number({ message: `${label} must be a number` })
    .refine(Number.isFinite, `${label} must be a finite number`)
    .min(0, `${label} cannot be negative`)
    .max(MAX_AMOUNT, `${label} is too large`)
    .refine(twoDecimals, `${label} can have at most 2 decimals`);

export const updateShippingSettingsSchema = z
  .object({
    shippingFee: amount('Shipping fee').optional(),
    freeShippingThreshold: amount('Free shipping threshold').optional(),
  })
  // Unknown members (zones, currency, ...) are rejected, not ignored.
  .strict()
  .refine((value) => value.shippingFee !== undefined || value.freeShippingThreshold !== undefined, {
    message: 'Provide shippingFee and/or freeShippingThreshold',
  });

export type UpdateShippingSettingsBodyInput = z.infer<typeof updateShippingSettingsSchema>;
