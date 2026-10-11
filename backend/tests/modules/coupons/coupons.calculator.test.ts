import { describe, expect, it } from 'vitest';

import { type CouponRules, evaluateCoupon, productDiscountCents } from '@/modules/coupons/coupons.calculator.js';

const NOW = new Date('2026-10-04T12:00:00Z');

const rules = (overrides: Partial<CouponRules> = {}): CouponRules => ({
  discountType: 'PERCENTAGE',
  discountValue: '10.00',
  maxDiscountAmount: null,
  minOrderAmount: null,
  usageLimitTotal: null,
  usageLimitPerUser: null,
  timesUsed: 0,
  startsAt: null,
  endsAt: null,
  isActive: true,
  deletedAt: null,
  ...overrides,
});

const context = (overrides: Partial<Parameters<typeof evaluateCoupon>[1]> = {}) => ({
  subtotalCents: 20_000,
  deliveryFeeCents: 0,
  userRedemptions: 0,
  now: NOW,
  ...overrides,
});

describe('Coupon calculator', () => {
  describe('productDiscountCents', () => {
    it('takes the percentage of the eligible amount', () => {
      expect(productDiscountCents(rules({ discountValue: '10.00' }), 20_000)).toBe(2_000);
      expect(productDiscountCents(rules({ discountValue: '12.5' }), 10_000)).toBe(1_250);
    });

    it('truncates a fractional cent instead of rounding up', () => {
      // 15% of 33.33 SAR = 4.9995 SAR -> 4.99 SAR
      expect(productDiscountCents(rules({ discountValue: '15.00' }), 3_333)).toBe(499);
    });

    it('caps a percentage at the maximum discount', () => {
      expect(productDiscountCents(rules({ discountValue: '50', maxDiscountAmount: '30.00' }), 20_000)).toBe(3_000);
    });

    it('never discounts more than the eligible amount', () => {
      expect(productDiscountCents(rules({ discountValue: '100' }), 5_000)).toBe(5_000);
      expect(productDiscountCents(rules({ discountType: 'FIXED_AMOUNT', discountValue: '500.00' }), 9_999)).toBe(9_999);
    });

    it('applies a fixed amount as configured', () => {
      expect(productDiscountCents(rules({ discountType: 'FIXED_AMOUNT', discountValue: '25.50' }), 20_000)).toBe(2_550);
    });

    it('gives no product discount for free delivery and nothing on an empty amount', () => {
      expect(productDiscountCents(rules({ discountType: 'FREE_DELIVERY', discountValue: '0' }), 20_000)).toBe(0);
      expect(productDiscountCents(rules(), 0)).toBe(0);
    });
  });

  describe('evaluateCoupon', () => {
    it('accepts a valid coupon and returns both discounts', () => {
      expect(evaluateCoupon(rules(), context())).toEqual({ ok: true, discountCents: 2_000, deliveryDiscountCents: 0 });
    });

    it('waives the whole delivery fee for free delivery', () => {
      expect(
        evaluateCoupon(rules({ discountType: 'FREE_DELIVERY', discountValue: '0' }), context({ deliveryFeeCents: 1_500 })),
      ).toEqual({ ok: true, discountCents: 0, deliveryDiscountCents: 1_500 });
    });

    it.each([
      ['missing', null, 'COUPON_NOT_FOUND'],
      ['soft-deleted', rules({ deletedAt: NOW }), 'COUPON_NOT_FOUND'],
      ['inactive', rules({ isActive: false }), 'COUPON_INACTIVE'],
      ['not started', rules({ startsAt: new Date('2026-10-05T00:00:00Z') }), 'COUPON_NOT_STARTED'],
      ['expired', rules({ endsAt: new Date('2026-10-04T11:59:59Z') }), 'COUPON_EXPIRED'],
      ['ending exactly now', rules({ endsAt: NOW }), 'COUPON_EXPIRED'],
      ['used up', rules({ usageLimitTotal: 3, timesUsed: 3 }), 'COUPON_USAGE_LIMIT_REACHED'],
    ] as const)('refuses a %s coupon', (_label, coupon, reason) => {
      expect(evaluateCoupon(coupon, context())).toEqual({ ok: false, reason });
    });

    it('enforces the per-customer limit', () => {
      expect(evaluateCoupon(rules({ usageLimitPerUser: 1 }), context({ userRedemptions: 1 }))).toEqual({
        ok: false,
        reason: 'COUPON_PER_USER_LIMIT_REACHED',
      });
      expect(evaluateCoupon(rules({ usageLimitPerUser: 2 }), context({ userRedemptions: 1 })).ok).toBe(true);
    });

    it('reports the minimum order and the shortfall', () => {
      expect(evaluateCoupon(rules({ minOrderAmount: '250.00' }), context({ subtotalCents: 20_000 }))).toEqual({
        ok: false,
        reason: 'COUPON_MIN_ORDER_NOT_MET',
        minOrderCents: 25_000,
        shortfallCents: 5_000,
      });
      expect(evaluateCoupon(rules({ minOrderAmount: '200.00' }), context({ subtotalCents: 20_000 })).ok).toBe(true);
    });

    it('accepts a coupon from its start instant', () => {
      expect(evaluateCoupon(rules({ startsAt: NOW }), context()).ok).toBe(true);
    });
  });
});
