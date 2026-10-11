import { formatMoney } from "@/lib/format";
import type { CouponListQuery, CouponRedemptionListQuery } from "@/services/api/coupons.api";
import type { CouponPayload } from "@/types/admin";
import type {
  CouponDiscountType,
  CouponFilterValues,
  CouponFormValues,
  CouponItem,
  CouponStatus,
  RedemptionFilterValues,
} from "../types/coupon.types";

export const COUPON_TYPE_LABEL: Record<CouponDiscountType, string> = {
  PERCENTAGE: "Percentage",
  FIXED_AMOUNT: "Fixed amount",
  FREE_DELIVERY: "Free delivery",
};

export const COUPON_STATUS_LABEL: Record<CouponStatus, string> = {
  ACTIVE: "Active",
  SCHEDULED: "Scheduled",
  EXPIRED: "Expired",
  EXHAUSTED: "Used up",
  INACTIVE: "Disabled",
};

export const COUPON_STATUS_HINT: Record<CouponStatus, string> = {
  ACTIVE: "Customers can apply it now.",
  SCHEDULED: "Enabled, but the start date has not been reached.",
  EXPIRED: "The end date has passed.",
  EXHAUSTED: "The total usage limit has been reached.",
  INACTIVE: "Disabled by an admin; customers cannot apply it.",
};

export const EMPTY_COUPON_FILTERS: CouponFilterValues = { search: "", type: "", status: "" };
export const EMPTY_REDEMPTION_FILTERS: RedemptionFilterValues = { search: "", from: "", to: "" };

/** "15% off (max 50.00 SAR)", "25.00 SAR off" or "Free delivery". */
export function couponValueLabel(
  coupon: Pick<CouponItem, "discountType" | "discountValue" | "maxDiscountAmount">,
  currency = "SAR"
): string {
  if (coupon.discountType === "PERCENTAGE") {
    const percent = `${coupon.discountValue}% off`;
    return coupon.maxDiscountAmount !== null ? `${percent} (max ${formatMoney(coupon.maxDiscountAmount, currency)})` : percent;
  }
  if (coupon.discountType === "FIXED_AMOUNT") return `${formatMoney(coupon.discountValue, currency)} off`;
  return "Free delivery";
}

/** "3 / 100", or "3 / ∞" without a total limit. */
export function couponUsageLabel(coupon: Pick<CouponItem, "timesUsed" | "usageLimitTotal">): string {
  return `${coupon.timesUsed.toLocaleString()} / ${coupon.usageLimitTotal === null ? "∞" : coupon.usageLimitTotal.toLocaleString()}`;
}

export function emptyCouponForm(): CouponFormValues {
  return {
    code: "",
    description: "",
    discountType: "PERCENTAGE",
    discountValue: "",
    maxDiscountAmount: "",
    minOrderAmount: "",
    usageLimitTotal: "",
    usageLimitPerUser: "",
    startsAt: "",
    endsAt: "",
    isActive: true,
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** ISO timestamp to the browser's local `datetime-local` value. */
export function toLocalDateTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIso(local: string): string | null {
  return local ? new Date(local).toISOString() : null;
}

const optionalNumber = (value: string) => (value.trim() === "" ? null : Number(value));

export function couponToFormValues(coupon: CouponItem): CouponFormValues {
  return {
    code: coupon.code,
    description: coupon.description ?? "",
    discountType: coupon.discountType,
    discountValue: coupon.discountType === "FREE_DELIVERY" ? "" : String(coupon.discountValue),
    maxDiscountAmount: coupon.maxDiscountAmount === null ? "" : String(coupon.maxDiscountAmount),
    minOrderAmount: coupon.minOrderAmount === null ? "" : String(coupon.minOrderAmount),
    usageLimitTotal: coupon.usageLimitTotal === null ? "" : String(coupon.usageLimitTotal),
    usageLimitPerUser: coupon.usageLimitPerUser === null ? "" : String(coupon.usageLimitPerUser),
    startsAt: toLocalDateTime(coupon.startsAt),
    endsAt: toLocalDateTime(coupon.endsAt),
    isActive: coupon.isActive,
  };
}

/**
 * Free delivery has no value and only percentage coupons have a cap, so those fields are sent as
 * 0 / null whatever the form holds. The code is left out of an edit when it did not change, so an
 * already-used coupon can still be edited (its code is locked).
 */
export function toCouponPayload(values: CouponFormValues, original?: CouponItem): CouponPayload {
  const code = values.code.trim().toUpperCase();
  const payload: CouponPayload = {
    description: values.description.trim() || null,
    discountType: values.discountType,
    discountValue: values.discountType === "FREE_DELIVERY" ? 0 : Number(values.discountValue),
    maxDiscountAmount: values.discountType === "PERCENTAGE" ? optionalNumber(values.maxDiscountAmount) : null,
    minOrderAmount: optionalNumber(values.minOrderAmount),
    usageLimitTotal: optionalNumber(values.usageLimitTotal),
    usageLimitPerUser: optionalNumber(values.usageLimitPerUser),
    startsAt: toIso(values.startsAt),
    endsAt: toIso(values.endsAt),
    isActive: values.isActive,
  };
  if (!original || original.code !== code) payload.code = code;
  return payload;
}

export function toCouponListQuery(filters: CouponFilterValues, search: string): Omit<CouponListQuery, "page" | "limit"> {
  const term = search.trim();
  return {
    ...(term && { search: term }),
    ...(filters.type && { type: filters.type }),
    ...(filters.status && { status: filters.status }),
  };
}

/** Whole UTC days, matching how the backend stores timestamps. */
export function toRedemptionQuery(
  filters: Omit<RedemptionFilterValues, "search">,
  search: string
): Omit<CouponRedemptionListQuery, "page" | "limit" | "couponId"> {
  const term = search.trim();
  return {
    ...(term && { search: term }),
    ...(filters.from && { from: `${filters.from}T00:00:00.000Z` }),
    ...(filters.to && { to: `${filters.to}T23:59:59.999Z` }),
  };
}

export function hasActiveFilters(filters: object): boolean {
  return Object.values(filters).some((value) => typeof value === "string" && value.trim() !== "");
}
