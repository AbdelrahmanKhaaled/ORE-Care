/**
 * Coupon rules and discount arithmetic in integer cents (halalas), so no floating point is involved.
 *
 * PERCENTAGE     floor(eligible × percent / 100), capped by the maximum discount and by the eligible amount.
 * FIXED_AMOUNT   the configured amount, never more than the eligible amount.
 * FREE_DELIVERY  the whole delivery fee; products are not discounted.
 *
 * "Eligible" is the product subtotal after product discounts (delivery excluded). A fractional cent is
 * truncated, so a coupon never discounts more than its configured rate. See docs/coupons/coupons.md.
 */
import { DiscountType } from '../../generated/prisma/enums.js';

export const COUPON_REJECTION_REASONS = [
  'COUPON_NOT_FOUND',
  'COUPON_INACTIVE',
  'COUPON_NOT_STARTED',
  'COUPON_EXPIRED',
  'COUPON_USAGE_LIMIT_REACHED',
  'COUPON_PER_USER_LIMIT_REACHED',
  'COUPON_MIN_ORDER_NOT_MET',
] as const;

export type CouponRejectionReason = (typeof COUPON_REJECTION_REASONS)[number];

export interface CouponRules {
  discountType: DiscountType;
  discountValue: { toString(): string } | number;
  maxDiscountAmount: { toString(): string } | number | null;
  minOrderAmount: { toString(): string } | number | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  /** Redemptions counted against the total limit (cancelled orders excluded). */
  timesUsed: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface CouponContext {
  subtotalCents: number;
  deliveryFeeCents: number;
  /** The customer's redemptions of this coupon on orders that were not cancelled. */
  userRedemptions: number;
  now: Date;
}

export type CouponEvaluation =
  | { ok: true; discountCents: number; deliveryDiscountCents: number }
  | { ok: false; reason: CouponRejectionReason; minOrderCents?: number; shortfallCents?: number };

/** Applies every rule in a fixed order so the same coupon always fails for the same reason. */
export function evaluateCoupon(coupon: CouponRules | null, context: CouponContext): CouponEvaluation {
  if (!coupon || coupon.deletedAt !== null) return { ok: false, reason: 'COUPON_NOT_FOUND' };
  if (!coupon.isActive) return { ok: false, reason: 'COUPON_INACTIVE' };
  if (coupon.startsAt && context.now < coupon.startsAt) return { ok: false, reason: 'COUPON_NOT_STARTED' };
  if (coupon.endsAt && context.now >= coupon.endsAt) return { ok: false, reason: 'COUPON_EXPIRED' };
  if (coupon.usageLimitTotal !== null && coupon.timesUsed >= coupon.usageLimitTotal) {
    return { ok: false, reason: 'COUPON_USAGE_LIMIT_REACHED' };
  }
  if (coupon.usageLimitPerUser !== null && context.userRedemptions >= coupon.usageLimitPerUser) {
    return { ok: false, reason: 'COUPON_PER_USER_LIMIT_REACHED' };
  }

  const minOrderCents = coupon.minOrderAmount === null ? 0 : toCents(coupon.minOrderAmount);
  if (context.subtotalCents < minOrderCents) {
    return {
      ok: false,
      reason: 'COUPON_MIN_ORDER_NOT_MET',
      minOrderCents,
      shortfallCents: minOrderCents - context.subtotalCents,
    };
  }

  return {
    ok: true,
    discountCents: productDiscountCents(coupon, context.subtotalCents),
    deliveryDiscountCents:
      coupon.discountType === DiscountType.FREE_DELIVERY ? Math.max(0, context.deliveryFeeCents) : 0,
  };
}

/** Discount on the products; 0 for FREE_DELIVERY. Never negative and never above the eligible amount. */
export function productDiscountCents(
  coupon: Pick<CouponRules, 'discountType' | 'discountValue' | 'maxDiscountAmount'>,
  eligibleCents: number,
): number {
  if (eligibleCents <= 0) return 0;

  if (coupon.discountType === DiscountType.PERCENTAGE) {
    // Percent in basis points (12.5% = 1250) keeps the multiplication in integers.
    const basisPoints = Math.round(Number(coupon.discountValue.toString()) * 100);
    const raw = Math.floor((eligibleCents * basisPoints) / 10_000);
    const cap = coupon.maxDiscountAmount === null ? raw : toCents(coupon.maxDiscountAmount);
    return clamp(Math.min(raw, cap), eligibleCents);
  }

  if (coupon.discountType === DiscountType.FIXED_AMOUNT) {
    return clamp(toCents(coupon.discountValue), eligibleCents);
  }

  return 0;
}

function clamp(cents: number, maxCents: number): number {
  return Math.max(0, Math.min(cents, maxCents));
}

export function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

export function centsToDecimalString(cents: number): string {
  return (cents / 100).toFixed(2);
}
