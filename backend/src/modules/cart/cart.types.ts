import type { SizeUnit } from '../../generated/prisma/enums.js';
import type { CartCouponResponse } from '../coupons/coupons.types.js';

export interface CartItemProductSummary {
  id: string;
  name: string;
  slug: string;
}

/** Why a line cannot be checked out as it is; null when it can. */
export type CartItemUnavailableReason =
  | 'PRODUCT_UNAVAILABLE'
  | 'VARIANT_UNAVAILABLE'
  | 'OUT_OF_STOCK'
  | 'INSUFFICIENT_STOCK';

export interface CartItemResponse {
  id: string;
  variantId: string;
  sku: string;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  product: CartItemProductSummary;
  brand: { id: string; name: string; slug: string };
  /** Units that can be ordered right now: on-hand stock capped at the per-line limit. */
  availableQuantity: number;
  unavailableReason: CartItemUnavailableReason | null;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  subtotal: number;
  /** False when the variant/product was deactivated or stock dropped below the cart quantity. */
  isAvailable: boolean;
}

export interface CartSummary {
  totalItems: number;
  /** Products after product discounts (the subtotal). */
  totalPrice: number;
  /** Product discount of the applied coupon; 0 without a valid coupon. */
  couponDiscount: number;
  /** Subtotal minus the coupon discount. Delivery and loyalty points are priced at checkout. */
  total: number;
}

export interface CartResponse {
  id: string;
  items: CartItemResponse[];
  summary: CartSummary;
  coupon: CartCouponResponse | null;
}

export interface ApplyCouponInput {
  code: string;
}

export interface AddCartItemInput {
  variantId: string;
  quantity: number;
}

export interface CartLineRequest {
  variantId: string;
  quantity: number;
}

/** How much of a requested line made it into the cart; `reason` explains a shortfall. */
export interface CartLineOutcome {
  added: number;
  reason: 'UNAVAILABLE' | 'OUT_OF_STOCK' | null;
}

export interface UpdateCartItemInput {
  quantity: number;
}
