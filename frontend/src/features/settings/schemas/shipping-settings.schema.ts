import { z } from "zod";

/** Mirrors backend `settings.validation.ts`: non-negative, at most 2 decimals, DECIMAL(12,2) range. */
export const SHIPPING_AMOUNT_MAX = 9_999_999_999.99;
const DECIMAL = /^\d+(\.\d{1,2})?$/;

const amount = (label: string) =>
  z
    .string()
    .trim()
    .refine((value) => value !== "", `Enter the ${label.toLowerCase()}`)
    .refine((value) => value === "" || DECIMAL.test(value), `${label} must be 0 or more, with up to 2 decimals`)
    .refine((value) => !DECIMAL.test(value) || Number(value) <= SHIPPING_AMOUNT_MAX, `${label} is too large`);

export const shippingSettingsFormSchema = z.object({
  shippingFee: amount("Shipping fee"),
  freeShippingThreshold: amount("Free shipping threshold"),
});

export type ShippingSettingsFormValues = z.infer<typeof shippingSettingsFormSchema>;

/** Inputs show the stored amounts with two decimals (e.g. "20.00"). */
export function toShippingFormValues(settings: { shippingFee: number; freeShippingThreshold: number }): ShippingSettingsFormValues {
  return {
    shippingFee: settings.shippingFee.toFixed(2),
    freeShippingThreshold: settings.freeShippingThreshold.toFixed(2),
  };
}

export function toShippingPayload(values: ShippingSettingsFormValues) {
  return { shippingFee: Number(values.shippingFee), freeShippingThreshold: Number(values.freeShippingThreshold) };
}
