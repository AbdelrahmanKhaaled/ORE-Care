import { formatPrice } from "@/lib/format";
import { isApiError } from "@/types/api-error";
import type { CartCoupon, CouponDiscountType, CouponRejectionReason } from "@/types/cart";

/** Mirrors `applyCouponSchema` (backend `coupons.validation.ts`). */
export const COUPON_CODE_MAX_LENGTH = 40;

export function normalizeCouponCode(value: string): string {
  return value.trim().toUpperCase();
}

/** "10% off", "25.00 SAR off" or "Free delivery". */
export function couponOfferLabel(coupon: Pick<CartCoupon, "discountType" | "discountValue" | "maxDiscountAmount">): string {
  switch (coupon.discountType) {
    case "PERCENTAGE": {
      const percent = `${Number(coupon.discountValue.toFixed(2))}% off`;
      return coupon.maxDiscountAmount !== null ? `${percent} (up to ${formatPrice(coupon.maxDiscountAmount)})` : percent;
    }
    case "FIXED_AMOUNT":
      return `${formatPrice(coupon.discountValue)} off`;
    case "FREE_DELIVERY":
      return "Free delivery";
  }
}

export function isFreeDelivery(type: CouponDiscountType): boolean {
  return type === "FREE_DELIVERY";
}

/** What went wrong and what the customer can do about it. */
export interface CouponProblem {
  title: string;
  nextStep: string;
  /** Validation/format problems belong next to the field; the rest are shown as an alert. */
  field: boolean;
}

const REASON_COPY: Record<CouponRejectionReason, Omit<CouponProblem, "field">> = {
  COUPON_NOT_FOUND: {
    title: "This coupon code is not valid.",
    nextStep: "Check the spelling and try again.",
  },
  COUPON_INACTIVE: {
    title: "This coupon is no longer active.",
    nextStep: "Remove it or try a different code.",
  },
  COUPON_NOT_STARTED: {
    title: "This coupon is not active yet.",
    nextStep: "Check when the offer starts, or try a different code.",
  },
  COUPON_EXPIRED: {
    title: "This coupon has expired.",
    nextStep: "Remove it or try a different code.",
  },
  COUPON_USAGE_LIMIT_REACHED: {
    title: "This coupon has reached its usage limit.",
    nextStep: "Remove it or try a different code.",
  },
  COUPON_PER_USER_LIMIT_REACHED: {
    title: "You've already used this coupon the maximum number of times.",
    nextStep: "Remove it or try a different code.",
  },
  COUPON_MIN_ORDER_NOT_MET: {
    title: "Your order is below this coupon's minimum.",
    nextStep: "Add more products to use it.",
  },
};

function minOrderCopy(minOrderAmount: number | null | undefined, shortfallAmount: number | null | undefined) {
  if (typeof minOrderAmount !== "number" || typeof shortfallAmount !== "number") return REASON_COPY.COUPON_MIN_ORDER_NOT_MET;
  return {
    title: `This coupon needs a minimum order of ${formatPrice(minOrderAmount)}.`,
    nextStep: `Add ${formatPrice(shortfallAmount)} more to use it.`,
  };
}

function isRejectionReason(reason: unknown): reason is CouponRejectionReason {
  return typeof reason === "string" && reason in REASON_COPY;
}

/** Why an attached coupon stopped applying (cart `coupon.status === "INVALID"`). */
export function invalidCouponProblem(coupon: CartCoupon): CouponProblem {
  if (coupon.reason === "COUPON_MIN_ORDER_NOT_MET") {
    return { ...minOrderCopy(coupon.minOrderAmount, coupon.shortfallAmount), field: false };
  }
  if (isRejectionReason(coupon.reason)) return { ...REASON_COPY[coupon.reason], field: false };
  return { title: coupon.message ?? "This coupon no longer applies.", nextStep: "Remove it to continue.", field: false };
}

interface CouponErrorDetails {
  reason?: unknown;
  minOrderAmount?: unknown;
  shortfallAmount?: unknown;
  retryAfterSeconds?: unknown;
}

/** Maps a refused `POST /cart/coupon` (backend `coupons.service.ts`, `cart.service.ts`) to customer copy. */
export function couponApplyProblem(error: unknown): CouponProblem {
  if (!isApiError(error) || error.status === 0) {
    return {
      title: "We couldn't reach ORÈ CARE.",
      nextStep: "Check your connection and try again.",
      field: false,
    };
  }
  const details = (typeof error.details === "object" && error.details !== null ? error.details : {}) as CouponErrorDetails;

  if (error.status === 422) {
    return {
      title: error.errors[0]?.message ?? "Enter a valid coupon code.",
      nextStep: "Codes use letters, numbers, dashes and underscores.",
      field: true,
    };
  }
  if (error.status === 429 || details.reason === "COUPON_ATTEMPTS_EXCEEDED") {
    const seconds = typeof details.retryAfterSeconds === "number" ? details.retryAfterSeconds : null;
    const minutes = seconds === null ? null : Math.max(1, Math.ceil(seconds / 60));
    return {
      title: "Too many coupon attempts.",
      nextStep: minutes === null ? "Please wait a few minutes and try again." : `Please wait ${minutes} min and try again.`,
      field: false,
    };
  }
  if (details.reason === "CART_EMPTY") {
    return { title: "Your cart is empty.", nextStep: "Add products before applying a coupon.", field: false };
  }
  if (details.reason === "COUPON_MIN_ORDER_NOT_MET") {
    const min = typeof details.minOrderAmount === "number" ? details.minOrderAmount : null;
    const shortfall = typeof details.shortfallAmount === "number" ? details.shortfallAmount : null;
    return { ...minOrderCopy(min, shortfall), field: true };
  }
  if (isRejectionReason(details.reason)) return { ...REASON_COPY[details.reason], field: true };
  if (error.status === 401) {
    return { title: "Your session has ended.", nextStep: "Sign in again to apply a coupon.", field: false };
  }
  return {
    title: "We couldn't apply this coupon right now.",
    nextStep: "Please try again in a moment.",
    field: false,
  };
}

/** Maps a refused `DELETE /cart/coupon`. */
export function couponRemoveProblem(error: unknown): CouponProblem {
  if (isApiError(error) && error.status !== 0) {
    return { title: "We couldn't remove the coupon.", nextStep: "Please try again.", field: false };
  }
  return { title: "We couldn't reach ORÈ CARE.", nextStep: "Check your connection and try removing the coupon again.", field: false };
}
