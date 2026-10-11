import type { DiscountType, OrderStatus } from '../../generated/prisma/enums.js';
import type { CouponRejectionReason } from './coupons.calculator.js';

/** Derived from the flag, the dates and the usage; never stored. */
export type CouponStatus = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'EXHAUSTED' | 'INACTIVE';

/**
 * The coupon attached to the customer's cart. Internal IDs and limits are not exposed;
 * `status` is INVALID when the coupon stopped applying after it was added (it stays attached
 * until the customer removes it, and checkout refuses it).
 */
export interface CartCouponResponse {
  code: string;
  discountType: DiscountType;
  /** Percent for PERCENTAGE, amount for FIXED_AMOUNT, 0 for FREE_DELIVERY. */
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number | null;
  status: 'APPLIED' | 'INVALID';
  /** Product discount right now (0 when INVALID or FREE_DELIVERY). */
  discountAmount: number;
  freeDelivery: boolean;
  reason: CouponRejectionReason | null;
  message: string | null;
  /** How much more must be added to the cart when the minimum order is not met. */
  shortfallAmount: number | null;
}

/** The coupon part of a checkout quote. */
export interface CheckoutCouponQuote {
  couponId: string;
  code: string;
  discountType: DiscountType;
  discountCents: number;
  deliveryDiscountCents: number;
}

export interface CheckoutCouponResponse {
  code: string;
  discountType: DiscountType;
  discountAmount: number;
  deliveryDiscountAmount: number;
}

export interface AdminCouponResponse {
  id: string;
  code: string;
  description: string | null;
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number | null;
  usageLimitTotal: number | null;
  usageLimitPerUser: number | null;
  timesUsed: number;
  startsAt: Date | null;
  endsAt: Date | null;
  isActive: boolean;
  status: CouponStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminCouponDetailResponse extends AdminCouponResponse {
  usage: {
    /** Redemptions on orders that were not cancelled (what the limits count). */
    redemptions: number;
    cancelledRedemptions: number;
    uniqueCustomers: number;
    totalDiscount: number;
    remainingUses: number | null;
  };
}

export interface AdminCouponRedemptionResponse {
  id: string;
  couponId: string;
  /** The code as charged on the order, even if the coupon was renamed later. */
  couponCode: string;
  discountAmount: number;
  createdAt: Date;
  customer: { id: string; fullName: string; phone: string };
  order: { id: string; orderNumber: string; status: OrderStatus; totalAmount: number };
}
