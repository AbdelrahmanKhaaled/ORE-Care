import { describe, expect, it } from "vitest";

import {
  canEditQuantity,
  cartItemLabel,
  cartItemSize,
  cartMutationProblem,
  cartSavings,
  emptied,
  isCheckoutReady,
  maxQuantityForItem,
  unavailableMessage,
  withoutItem,
} from "@/features/cart/lib/cart";
import { cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { ApiError } from "@/types/api-error";

describe("cart helpers", () => {
  it("labels sizes and caps the stepper at stock and the per-line limit", () => {
    expect(cartItemSize(cartItem())).toBe("236 ml");
    expect(cartItemSize(cartItem({ sizeValue: null, sizeUnit: null }))).toBeNull();
    expect(cartItemLabel(cartItem())).toBe("Hydrating Cleanser (236 ml)");
    expect(cartItemLabel(cartItem({ sizeValue: null, sizeUnit: null }))).toBe("Hydrating Cleanser");
    expect(maxQuantityForItem(cartItem({ availableQuantity: 4 }))).toBe(4);
    expect(maxQuantityForItem(cartItem({ availableQuantity: 500 }))).toBe(99);
    expect(maxQuantityForItem(cartItem({ availableQuantity: 0 }))).toBe(1);
  });

  it("only allows checkout when every line is orderable", () => {
    expect(isCheckoutReady(undefined)).toBe(false);
    expect(isCheckoutReady(cartOf([]))).toBe(false);
    expect(isCheckoutReady(cartOf([cartItem(), serum()]))).toBe(true);
    expect(
      isCheckoutReady(cartOf([cartItem(), serum({ isAvailable: false, unavailableReason: "OUT_OF_STOCK", availableQuantity: 0 })])),
    ).toBe(false);
  });

  it("explains each unavailable reason and which lines can still be edited", () => {
    const short = cartItem({ isAvailable: false, unavailableReason: "INSUFFICIENT_STOCK", availableQuantity: 1 });
    expect(unavailableMessage(short)).toBe("Only 1 is left in stock. Lower the quantity to continue.");
    expect(canEditQuantity(short)).toBe(true);

    const gone = cartItem({ isAvailable: false, unavailableReason: "PRODUCT_UNAVAILABLE" });
    expect(unavailableMessage(gone)).toMatch(/no longer available/);
    expect(canEditQuantity(gone)).toBe(false);
    expect(unavailableMessage(cartItem({ unavailableReason: "OUT_OF_STOCK" }))).toMatch(/sold out/);
    expect(unavailableMessage(cartItem())).toBeNull();
  });

  it("derives savings from compare-at prices without float drift", () => {
    expect(cartSavings(cartOf([cartItem({ quantity: 3, unitPrice: 0.1, compareAtPrice: 0.3 })]))).toBe(0.6);
    expect(cartSavings(cartOf([serum()]))).toBe(0);
  });

  it("recomputes totals for optimistic remove and clear", () => {
    const cart = cartOf([cartItem(), serum()]);
    expect(withoutItem(cart, "item-1").summary).toEqual({ totalItems: 1, totalPrice: 350, couponDiscount: 0, total: 350 });
    expect(withoutItem(cart, "item-1").items.map((item) => item.id)).toEqual(["item-2"]);
    expect(emptied(cart)).toMatchObject({ items: [], summary: { totalItems: 0, totalPrice: 0 } });
  });

  it("classifies rejected mutations", () => {
    expect(cartMutationProblem(new ApiError("Insufficient stock", 409, "CONFLICT", [], { available: 3, requested: 5 }))).toEqual({
      kind: "stock",
      available: 3,
    });
    expect(cartMutationProblem(new ApiError("Too many", 400, "BAD_REQUEST"))).toEqual({ kind: "limit" });
    expect(cartMutationProblem(new ApiError("Cart item not found", 404, "NOT_FOUND"))).toEqual({ kind: "gone" });
    expect(cartMutationProblem(new Error("offline"))).toEqual({ kind: "other" });
  });
});
