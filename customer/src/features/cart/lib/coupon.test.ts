import { describe, expect, it } from "vitest";

import { couponApplyProblem, couponOfferLabel, invalidCouponProblem, normalizeCouponCode } from "@/features/cart/lib/coupon";
import { withoutItem } from "@/features/cart/lib/cart";
import { cartCoupon, cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { ApiError } from "@/types/api-error";

describe("coupon helpers", () => {
  it("normalizes codes like the backend", () => {
    expect(normalizeCouponCode("  save10 ")).toBe("SAVE10");
  });

  it("labels each coupon type", () => {
    expect(couponOfferLabel(cartCoupon({ discountValue: 12.5 }))).toBe("12.5% off");
    expect(couponOfferLabel(cartCoupon({ maxDiscountAmount: 50 }))).toBe("10% off (up to 50 SAR)");
    expect(couponOfferLabel(cartCoupon({ discountType: "FIXED_AMOUNT", discountValue: 25 }))).toBe("25 SAR off");
    expect(couponOfferLabel(cartCoupon({ discountType: "FREE_DELIVERY", discountValue: 0 }))).toBe("Free delivery");
  });

  it("maps refusals to a message and a next step", () => {
    expect(couponApplyProblem(new ApiError("x", 409, "CONFLICT", [], { reason: "COUPON_EXPIRED" }))).toEqual({
      title: "This coupon has expired.",
      nextStep: "Remove it or try a different code.",
      field: true,
    });
    expect(couponApplyProblem(new ApiError("x", 400, "BAD_REQUEST", [], { reason: "CART_EMPTY" })).title).toBe("Your cart is empty.");
    expect(couponApplyProblem(new ApiError("x", 422, "VALIDATION_ERROR", [{ path: "body.code", message: "Too long" }])).title).toBe(
      "Too long",
    );
    expect(couponApplyProblem(new ApiError("x", 500)).title).toBe("We couldn't apply this coupon right now.");
    expect(couponApplyProblem(new Error("boom")).nextStep).toBe("Check your connection and try again.");
  });

  it("explains an attached coupon that stopped applying", () => {
    expect(invalidCouponProblem(cartCoupon({ status: "INVALID", reason: "COUPON_USAGE_LIMIT_REACHED" })).title).toBe(
      "This coupon has reached its usage limit.",
    );
    expect(invalidCouponProblem(cartCoupon({ status: "INVALID", reason: null, message: "Server says no" })).title).toBe("Server says no");
  });

  it("caps the kept coupon discount at the new subtotal when a line is removed optimistically", () => {
    const cart = cartOf([cartItem(), serum()], cartCoupon({ discountType: "FIXED_AMOUNT", discountAmount: 500 }));
    expect(withoutItem(cart, "item-1").summary).toEqual({ totalItems: 1, totalPrice: 350, couponDiscount: 350, total: 0 });
  });
});
