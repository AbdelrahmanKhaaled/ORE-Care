import { MAX_QUANTITY_PER_LINE, sizeLabel } from "@/features/product/lib/product-detail";
import { isApiError } from "@/types/api-error";
import type { Cart, CartItem } from "@/types/cart";

export const CHECKOUT_PATH = "/checkout";

const toCents = (amount: number) => Math.round(amount * 100);

/** Size shown on a cart line ("30 ml"), or null when INBUCO sent no size. */
export function cartItemSize(item: CartItem): string | null {
  return sizeLabel(item);
}

/** Line name for messages: "Product (30 ml)", or just the product name without a size. */
export function cartItemLabel(item: CartItem): string {
  const size = cartItemSize(item);
  return size ? `${item.product.name} (${size})` : item.product.name;
}

/** Highest quantity the stepper offers: stock on hand, never above the per-line limit. */
export function maxQuantityForItem(item: CartItem): number {
  return Math.max(1, Math.min(item.availableQuantity, MAX_QUANTITY_PER_LINE));
}

/** A line whose quantity can still be changed: only "not enough stock" lines can be reduced to fit. */
export function canEditQuantity(item: CartItem): boolean {
  return item.unavailableReason === null || item.unavailableReason === "INSUFFICIENT_STOCK";
}

/** Customer-facing explanation for a line that blocks checkout. */
export function unavailableMessage(item: CartItem): string | null {
  switch (item.unavailableReason) {
    case "PRODUCT_UNAVAILABLE":
      return "This product is no longer available. Remove it to continue.";
    case "OUT_OF_STOCK":
      return "This product has sold out. Remove it to continue.";
    case "INSUFFICIENT_STOCK":
      return item.availableQuantity === 1
        ? "Only 1 is left in stock. Lower the quantity to continue."
        : `Only ${item.availableQuantity} are left in stock. Lower the quantity to continue.`;
    default:
      return null;
  }
}

export function invalidItems(cart: Cart): CartItem[] {
  return cart.items.filter((item) => !item.isAvailable);
}

/** Checkout needs at least one item and every line in stock at its quantity. */
export function isCheckoutReady(cart: Cart | undefined): boolean {
  return Boolean(cart && cart.items.length > 0 && invalidItems(cart).length === 0);
}

/** An attached coupon that stopped applying: checkout refuses it until it is removed. */
export function hasInvalidCoupon(cart: Cart | undefined): boolean {
  return cart?.coupon?.status === "INVALID";
}

/** What the customer saves against compare-at prices, from the server's line data. */
export function cartSavings(cart: Cart): number {
  const cents = cart.items.reduce((total, item) => {
    if (item.compareAtPrice === null || item.compareAtPrice <= item.unitPrice) return total;
    return total + (toCents(item.compareAtPrice) - toCents(item.unitPrice)) * item.quantity;
  }, 0);
  return cents / 100;
}

/** Optimistic cart without one line; totals are recomputed in cents like the backend. */
export function withoutItem(cart: Cart, itemId: string): Cart {
  const items = cart.items.filter((item) => item.id !== itemId);
  return { ...cart, items, summary: summarize(items, cart.summary.couponDiscount) };
}

export function emptied(cart: Cart): Cart {
  return { ...cart, items: [], summary: { totalItems: 0, totalPrice: 0, couponDiscount: 0, total: 0 } };
}

/**
 * The coupon discount is only re-priced by the server; until its response arrives the previous
 * discount is kept, capped at the new subtotal so the total never goes negative.
 */
function summarize(items: CartItem[], couponDiscount: number): Cart["summary"] {
  const subtotalCents = items.reduce((total, item) => total + toCents(item.subtotal), 0);
  const discountCents = Math.min(toCents(couponDiscount), subtotalCents);
  return {
    totalItems: items.reduce((total, item) => total + item.quantity, 0),
    totalPrice: subtotalCents / 100,
    couponDiscount: discountCents / 100,
    total: (subtotalCents - discountCents) / 100,
  };
}

export type CartMutationProblem =
  | { kind: "stock"; available: number }
  | { kind: "limit" }
  | { kind: "gone" }
  | { kind: "other" };

/** Classifies a rejected cart mutation: 409 stock, 400 per-line limit, 404 item or product gone. */
export function cartMutationProblem(error: unknown): CartMutationProblem {
  if (!isApiError(error)) return { kind: "other" };
  if (error.status === 409) {
    const details = error.details;
    const available =
      typeof details === "object" && details !== null && "available" in details && typeof details.available === "number"
        ? details.available
        : 0;
    return { kind: "stock", available };
  }
  if (error.status === 400) return { kind: "limit" };
  if (error.status === 404) return { kind: "gone" };
  return { kind: "other" };
}
