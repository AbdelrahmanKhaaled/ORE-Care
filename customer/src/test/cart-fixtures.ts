import type { Cart, CartCoupon, CartItem } from "@/types/cart";

export function cartItem(overrides: Partial<CartItem> = {}): CartItem {
  const item: CartItem = {
    id: "item-1",
    variantId: "var-236",
    sku: "CRV-HYD-236",
    sizeValue: 236,
    sizeUnit: "ML",
    product: { id: "prod-1", name: "Hydrating Cleanser", slug: "hydrating-cleanser" },
    brand: { id: "brand-1", name: "CeraVe", slug: "cerave" },
    image: "https://cdn.test/cleanser.jpg",
    quantity: 2,
    unitPrice: 430,
    compareAtPrice: 480,
    subtotal: 860,
    isAvailable: true,
    availableQuantity: 20,
    unavailableReason: null,
    ...overrides,
  };
  return { ...item, subtotal: overrides.subtotal ?? item.unitPrice * item.quantity };
}

/** Totals are derived from the lines and the coupon's discount, as the backend does. */
export function cartOf(items: CartItem[], coupon: CartCoupon | null = null): Cart {
  const totalPrice = items.reduce((total, item) => total + item.subtotal, 0);
  const couponDiscount = coupon?.status === "APPLIED" ? coupon.discountAmount : 0;
  return {
    id: "cart-1",
    items,
    summary: {
      totalItems: items.reduce((total, item) => total + item.quantity, 0),
      totalPrice,
      couponDiscount,
      total: totalPrice - couponDiscount,
    },
    coupon,
  };
}

export function cartCoupon(overrides: Partial<CartCoupon> = {}): CartCoupon {
  return {
    code: "SAVE10",
    discountType: "PERCENTAGE",
    discountValue: 10,
    maxDiscountAmount: null,
    minOrderAmount: null,
    status: "APPLIED",
    discountAmount: 121,
    freeDelivery: false,
    reason: null,
    message: null,
    shortfallAmount: null,
    ...overrides,
  };
}

export const serum = (overrides: Partial<CartItem> = {}) =>
  cartItem({
    id: "item-2",
    variantId: "var-30",
    sku: "TO-NIA-30",
    sizeValue: 30,
    product: { id: "prod-2", name: "Niacinamide Serum", slug: "niacinamide-serum" },
    brand: { id: "brand-2", name: "The Ordinary", slug: "the-ordinary" },
    quantity: 1,
    unitPrice: 350,
    compareAtPrice: null,
    availableQuantity: 5,
    ...overrides,
  });
