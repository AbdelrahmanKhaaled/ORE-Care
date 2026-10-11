import { describe, expect, it } from "vitest";
import type { CouponItem } from "@/types/admin";
import { couponFormSchema } from "../schemas/coupon.schema";
import {
  couponToFormValues,
  couponUsageLabel,
  couponValueLabel,
  emptyCouponForm,
  toCouponPayload,
  toRedemptionQuery,
} from "./coupon-format";

const base: CouponItem = {
  id: "c1",
  code: "FIX50",
  description: null,
  discountType: "FIXED_AMOUNT",
  discountValue: 50,
  maxDiscountAmount: null,
  minOrderAmount: null,
  usageLimitTotal: null,
  usageLimitPerUser: null,
  timesUsed: 0,
  startsAt: null,
  endsAt: null,
  isActive: true,
  status: "ACTIVE",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

const errorsOf = (values: Partial<ReturnType<typeof emptyCouponForm>>) => {
  const result = couponFormSchema.safeParse({ ...emptyCouponForm(), code: "CODE1", discountValue: "10", ...values });
  return result.success ? {} : Object.fromEntries(result.error.issues.map((issue) => [issue.path[0], issue.message]));
};

describe("coupon form rules", () => {
  it("accepts a valid percentage coupon", () => {
    expect(errorsOf({})).toEqual({});
  });

  it("mirrors the backend value rules per type", () => {
    expect(errorsOf({ discountValue: "0" }).discountValue).toBe("Percentage must be greater than 0 and at most 100");
    expect(errorsOf({ discountValue: "10.555" }).discountValue).toBe("Enter a percentage with up to 2 decimals");
    expect(errorsOf({ discountType: "FIXED_AMOUNT", discountValue: "0" }).discountValue).toBe("Amount must be greater than 0");
    expect(errorsOf({ discountType: "FREE_DELIVERY", discountValue: "" })).toEqual({});
  });

  it("ignores a stale cap on non-percentage coupons", () => {
    expect(errorsOf({ discountType: "FIXED_AMOUNT", maxDiscountAmount: "abc" })).toEqual({});
    expect(errorsOf({ maxDiscountAmount: "-1" }).maxDiscountAmount).toBe("Maximum discount must be a number with up to 2 decimals");
  });

  it("checks limits and code format", () => {
    expect(errorsOf({ usageLimitTotal: "1.5" }).usageLimitTotal).toBe("Usage limit must be a whole number");
    expect(errorsOf({ usageLimitPerUser: "0" }).usageLimitPerUser).toBe("Per-customer limit must be at least 1");
    expect(errorsOf({ code: "ab" }).code).toBe("Use 3-40 letters, numbers, dashes or underscores");
    expect(errorsOf({ code: "" }).code).toBe("Enter a code");
  });
});

describe("coupon payloads", () => {
  it("round-trips a coupon through the form", () => {
    const values = couponToFormValues({ ...base, minOrderAmount: 300, usageLimitTotal: 10, usageLimitPerUser: 2 });
    expect(toCouponPayload(values, base)).toEqual({
      description: null,
      discountType: "FIXED_AMOUNT",
      discountValue: 50,
      maxDiscountAmount: null,
      minOrderAmount: 300,
      usageLimitTotal: 10,
      usageLimitPerUser: 2,
      startsAt: null,
      endsAt: null,
      isActive: true,
    });
  });

  it("sends the code when it changed", () => {
    expect(toCouponPayload({ ...couponToFormValues(base), code: "fix60" }, base).code).toBe("FIX60");
  });

  it("converts local schedule times to ISO", () => {
    const payload = toCouponPayload({ ...couponToFormValues(base), startsAt: "2026-11-01T09:30" });
    expect(payload.startsAt).toBe(new Date("2026-11-01T09:30").toISOString());
  });
});

describe("coupon labels and queries", () => {
  it("labels values and usage", () => {
    expect(couponValueLabel(base)).toBe("50 SAR off");
    expect(couponValueLabel({ ...base, discountType: "PERCENTAGE", discountValue: 12.5 })).toBe("12.5% off");
    expect(couponValueLabel({ ...base, discountType: "FREE_DELIVERY", discountValue: 0 })).toBe("Free delivery");
    expect(couponUsageLabel({ timesUsed: 4, usageLimitTotal: null })).toBe("4 / ∞");
  });

  it("builds whole-day redemption queries", () => {
    expect(toRedemptionQuery({ from: "2026-10-01", to: "2026-10-02" }, " ORE-1 ")).toEqual({
      search: "ORE-1",
      from: "2026-10-01T00:00:00.000Z",
      to: "2026-10-02T23:59:59.999Z",
    });
  });
});
