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
  | 'OUT_OF_STOCK'
  | 'INSUFFICIENT_STOCK';

export interface CartItemResponse {
  id: string;
  productId: string;
  sku: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  product: CartItemProductSummary;
  brand: { id: string; name: string; slug: string } | null;
  /** Units that can be ordered right now: sellable stock capped at the per-line limit. */
  availableQuantity: number;
  unavailableReason: CartItemUnavailableReason | null;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  subtotal: number;
  /** False when the product was deactivated or stock dropped below the cart quantity. */
  isAvailable: boolean;
}

export interface CartSummary {
  totalItems: number;
  /** Sum of the lines at current ERP prices (the subtotal). */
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
  productId: string;
  quantity: number;
}

export interface CartLineRequest {
  productId: string;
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
