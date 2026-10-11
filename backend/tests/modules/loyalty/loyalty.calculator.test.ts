import { describe, expect, it } from 'vitest';

import {
  centsToDecimalString,
  maxRedeemablePoints,
  pointsEarnedFor,
  pointsValueCents,
  toCents,
} from '@/modules/loyalty/loyalty.calculator.js';

describe('Loyalty calculator', () => {
  describe('earning (100 SAR = 20 points)', () => {
    it.each([
      [10_000, 20],
      [15_000, 30],
      [40_000, 80],
      [500, 1],
      [50_000, 100],
    ])('%i halalas earn %i points', (cents, points) => {
      expect(pointsEarnedFor(cents)).toBe(points);
    });

    it('truncates fractional points instead of rounding up', () => {
      expect(pointsEarnedFor(9_999)).toBe(19);
      expect(pointsEarnedFor(499)).toBe(0);
      expect(pointsEarnedFor(1)).toBe(0);
    });

    it('never earns on zero, negative or invalid amounts', () => {
      expect(pointsEarnedFor(0)).toBe(0);
      expect(pointsEarnedFor(-10_000)).toBe(0);
      expect(pointsEarnedFor(Number.NaN)).toBe(0);
      expect(pointsEarnedFor(Number.POSITIVE_INFINITY)).toBe(0);
    });
  });

  describe('redemption (10 points = 1 SAR)', () => {
    it('values each point at 0.10 SAR', () => {
      expect(pointsValueCents(10)).toBe(100);
      expect(pointsValueCents(1_000)).toBe(10_000);
      expect(pointsValueCents(1)).toBe(10);
    });

    it('caps redeemable points at the balance', () => {
      expect(maxRedeemablePoints(1_000, 15_000)).toBe(1_000);
    });

    it('caps redeemable points at the amount payable so the total cannot go negative', () => {
      expect(maxRedeemablePoints(2_000, 15_000)).toBe(1_500);
      expect(maxRedeemablePoints(2_000, 15_005)).toBe(1_500);
    });

    it('allows nothing with no balance or nothing to pay', () => {
      expect(maxRedeemablePoints(0, 15_000)).toBe(0);
      expect(maxRedeemablePoints(-5, 15_000)).toBe(0);
      expect(maxRedeemablePoints(1_000, 0)).toBe(0);
    });
  });

  describe('money conversion', () => {
    it('converts decimal amounts to integer halalas without float drift', () => {
      expect(toCents('250.50')).toBe(25_050);
      expect(toCents('0.10')).toBe(10);
      expect(toCents(99.99)).toBe(9_999);
      expect(toCents({ toString: () => '1234.56' })).toBe(123_456);
    });

    it('formats halalas as a two-decimal string', () => {
      expect(centsToDecimalString(10_000)).toBe('100.00');
      expect(centsToDecimalString(5)).toBe('0.05');
    });
  });
});
