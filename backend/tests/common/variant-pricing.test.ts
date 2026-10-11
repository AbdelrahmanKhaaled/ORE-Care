import { describe, expect, it } from 'vitest';
import { isDiscountActive, resolveVariantPricing } from '../../src/common/utils/variant-pricing.js';

describe('Variant Pricing Resolution', () => {
  const baseVariant = {
    price: 160.0,
    compareAtPrice: 200.0,
    discountType: 'PERCENTAGE' as const,
    discountValue: 20,
    discountStartDate: new Date('2026-10-01T00:00:00Z'),
    discountEndDate: new Date('2026-10-31T23:59:59Z'),
  };

  it('detects active discount within duration window', () => {
    const during = new Date('2026-10-15T12:00:00Z');
    expect(isDiscountActive(baseVariant, during)).toBe(true);

    const pricing = resolveVariantPricing(baseVariant, during);
    expect(pricing.isDiscountActive).toBe(true);
    expect(pricing.price).toBe(160);
    expect(pricing.compareAtPrice).toBe(200);
  });

  it('detects scheduled future discount and reverts to original base price', () => {
    const before = new Date('2026-09-25T12:00:00Z');
    expect(isDiscountActive(baseVariant, before)).toBe(false);

    const pricing = resolveVariantPricing(baseVariant, before);
    expect(pricing.isDiscountActive).toBe(false);
    expect(pricing.price).toBe(200); // Base price before promotion
    expect(pricing.compareAtPrice).toBeNull();
  });

  it('detects expired discount and reverts to original base price', () => {
    const after = new Date('2026-11-05T12:00:00Z');
    expect(isDiscountActive(baseVariant, after)).toBe(false);

    const pricing = resolveVariantPricing(baseVariant, after);
    expect(pricing.isDiscountActive).toBe(false);
    expect(pricing.price).toBe(200); // Reverted base price
    expect(pricing.compareAtPrice).toBeNull();
  });

  it('handles variants without discount or schedule', () => {
    const regularVariant = {
      price: 220.0,
      compareAtPrice: null,
      discountType: null,
      discountValue: null,
      discountStartDate: null,
      discountEndDate: null,
    };

    const pricing = resolveVariantPricing(regularVariant);
    expect(pricing.isDiscountActive).toBe(false);
    expect(pricing.price).toBe(220);
    expect(pricing.compareAtPrice).toBeNull();
  });

  it('handles continuous discount with no start or end date', () => {
    const continuousVariant = {
      price: 150.0,
      compareAtPrice: 180.0,
      discountType: 'FIXED_AMOUNT' as const,
      discountValue: 30,
      discountStartDate: null,
      discountEndDate: null,
    };

    const pricing = resolveVariantPricing(continuousVariant);
    expect(pricing.isDiscountActive).toBe(true);
    expect(pricing.price).toBe(150);
    expect(pricing.compareAtPrice).toBe(180);
  });
});
