import { FulfillmentType } from '../../generated/prisma/enums.js';

/**
 * The shipping policy in integer cents. Its values always come from the stored, admin-editable shipping settings
 * (see ShippingSettingsService); nothing here knows any concrete amount.
 */
export interface ShippingPolicy {
  shippingFeeCents: number;
  freeShippingThresholdCents: number;
}

/**
 * What a shipping price depends on. Today only the fulfilment type and the qualifying amount matter (one rule for ALL
 * regions). A later zone or weight rule adds its inputs here (destination area/city, parcel weight, ...) and a policy
 * that reads them, without changing how checkout consumes the result.
 */
export interface ShippingPricingInput {
  fulfillmentType: FulfillmentType;
  /**
   * The order's products subtotal in cents: the sum of the lines at the server-resolved product price (after product
   * sale prices), BEFORE the coupon, loyalty redemption, shipping and the COD fee. It is the amount stored as
   * `orders.subtotal_amount`, so the threshold decision can always be re-checked from the order itself.
   */
  qualifyingAmountCents: number;
}

export type ShippingRule = 'PICKUP' | 'BELOW_FREE_SHIPPING_THRESHOLD' | 'FREE_SHIPPING_THRESHOLD_REACHED';

export interface ShippingQuote {
  /** The shipping fee before any free-delivery coupon. */
  feeCents: number;
  rule: ShippingRule;
  shippingFeeCents: number;
  freeShippingThresholdCents: number;
  /** How much more qualifying amount gives free shipping; 0 once reached (and for pickup). */
  remainingForFreeShippingCents: number;
}

/**
 * The current rule, for every region:
 *   qualifying amount <  threshold -> the configured shipping fee
 *   qualifying amount >= threshold -> free shipping
 * Pickup orders are never shipped, so they never pay shipping.
 */
export function calculateShipping(input: ShippingPricingInput, policy: ShippingPolicy): ShippingQuote {
  const base = {
    shippingFeeCents: policy.shippingFeeCents,
    freeShippingThresholdCents: policy.freeShippingThresholdCents,
  };
  if (input.fulfillmentType === FulfillmentType.PICKUP) {
    return { ...base, feeCents: 0, rule: 'PICKUP', remainingForFreeShippingCents: 0 };
  }
  if (input.qualifyingAmountCents >= policy.freeShippingThresholdCents) {
    return { ...base, feeCents: 0, rule: 'FREE_SHIPPING_THRESHOLD_REACHED', remainingForFreeShippingCents: 0 };
  }
  return {
    ...base,
    feeCents: policy.shippingFeeCents,
    rule: 'BELOW_FREE_SHIPPING_THRESHOLD',
    remainingForFreeShippingCents: policy.freeShippingThresholdCents - input.qualifyingAmountCents,
  };
}

/** Prices shipping for checkout. Implemented by ShippingSettingsService; a future zone/weight engine implements it too. */
export interface ShippingPricer {
  quote(input: ShippingPricingInput): Promise<ShippingQuote>;
}
