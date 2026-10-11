export type DiscountType = 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_DELIVERY';

export interface VariantPricingInput {
  price: unknown;
  compareAtPrice?: unknown | null;
  discountType?: DiscountType | null;
  discountValue?: unknown | null;
  discountStartDate?: Date | string | null;
  discountEndDate?: Date | string | null;
}

export interface ResolvedVariantPricing {
  price: number;
  compareAtPrice: number | null;
  isDiscountActive: boolean;
  discountType: DiscountType | null;
  discountValue: number | null;
  discountStartDate: Date | null;
  discountEndDate: Date | null;
}

export function isDiscountActive(
  variant: {
    discountType?: DiscountType | null;
    discountStartDate?: Date | string | null;
    discountEndDate?: Date | string | null;
  },
  now = new Date(),
): boolean {
  if (!variant.discountType) return false;

  const nowMs = now.getTime();
  const startsAtMs = variant.discountStartDate ? new Date(variant.discountStartDate).getTime() : null;
  const endsAtMs = variant.discountEndDate ? new Date(variant.discountEndDate).getTime() : null;

  if (startsAtMs !== null && startsAtMs > nowMs) return false;
  if (endsAtMs !== null && endsAtMs < nowMs) return false;

  return true;
}

export function resolveVariantPricing(
  variant: VariantPricingInput,
  now = new Date(),
): ResolvedVariantPricing {
  const storedPrice = Number(variant.price);
  const compareAt =
    variant.compareAtPrice !== null && variant.compareAtPrice !== undefined ? Number(variant.compareAtPrice) : null;
  const discountType = variant.discountType ?? null;
  const discountValue =
    variant.discountValue !== null && variant.discountValue !== undefined ? Number(variant.discountValue) : null;
  const discountStartDate = variant.discountStartDate ? new Date(variant.discountStartDate) : null;
  const discountEndDate = variant.discountEndDate ? new Date(variant.discountEndDate) : null;

  // If there's no discountType configured
  if (!discountType) {
    return {
      price: storedPrice,
      compareAtPrice: compareAt,
      isDiscountActive: false,
      discountType: null,
      discountValue: null,
      discountStartDate: null,
      discountEndDate: null,
    };
  }

  const active = isDiscountActive({ discountType, discountStartDate, discountEndDate }, now);

  if (active) {
    return {
      price: storedPrice,
      compareAtPrice: compareAt,
      isDiscountActive: true,
      discountType,
      discountValue,
      discountStartDate,
      discountEndDate,
    };
  }

  // Inactive (expired or future scheduled):
  // Effective selling price reverts to the base price (compareAtPrice), and compareAtPrice is hidden.
  const revertedPrice = compareAt !== null && compareAt > 0 ? compareAt : storedPrice;

  return {
    price: revertedPrice,
    compareAtPrice: null,
    isDiscountActive: false,
    discountType,
    discountValue,
    discountStartDate,
    discountEndDate,
  };
}
