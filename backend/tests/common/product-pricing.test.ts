import { describe, expect, it } from 'vitest';

import { resolveProductPricing } from '@/common/utils/product-pricing.js';

describe('resolveProductPricing', () => {
  it('uses the regular (ERP) price when no sale price exists', () => {
    expect(resolveProductPricing({ regularPrice: '115.00' })).toEqual({
      price: 115, regularPrice: 115, salePrice: null, compareAtPrice: null, onSale: false,
    });
  });

  it('uses a lower ERP sale price and shows the regular price as the comparison', () => {
    expect(resolveProductPricing({ regularPrice: 115, salePrice: 99 })).toEqual({
      price: 99, regularPrice: 115, salePrice: 99, compareAtPrice: 115, onSale: true,
    });
  });

  it('prefers an explicit ERP compare-at price while on sale', () => {
    expect(resolveProductPricing({ regularPrice: 115, salePrice: 99, compareAtPrice: 130 }).compareAtPrice).toBe(130);
  });

  it('ignores a sale price that is not lower than the regular price', () => {
    expect(resolveProductPricing({ regularPrice: 100, salePrice: 100 })).toMatchObject({ price: 100, onSale: false, salePrice: null });
    expect(resolveProductPricing({ regularPrice: 100, salePrice: 120 })).toMatchObject({ price: 100, onSale: false });
  });

  it('shows compare-at only when it is higher than the charged price', () => {
    expect(resolveProductPricing({ regularPrice: 100, compareAtPrice: 120 }).compareAtPrice).toBe(120);
    expect(resolveProductPricing({ regularPrice: 100, compareAtPrice: 90 }).compareAtPrice).toBeNull();
  });
});
