import type { ProductRef, SizeUnit } from "@/types/catalog";

/** Why a line cannot be checked out; `null` when it can (backend `CartItemUnavailableReason`). */
export type CartItemUnavailableReason = "PRODUCT_UNAVAILABLE" | "OUT_OF_STOCK" | "INSUFFICIENT_STOCK";

/** Shapes returned by the authenticated `/cart` endpoints (backend `cart.types.ts`). Lines are per product. */
export interface CartItem {
  id: string;
  productId: string;
  /** Null when INBUCO sent no SKU. */
  sku: string | null;
  sizeValue: number | null;
  sizeUnit: SizeUnit | null;
  product: ProductRef;
  /** Null when INBUCO sent no brand. */
  brand: ProductRef | null;
  image: string | null;
  quantity: number;
  unitPrice: number;
  compareAtPrice: number | null;
  subtotal: number;
  isAvailable: boolean;
  /** Units that can be ordered on this line: stock on hand, capped at the per-line limit. */
  availableQuantity: number;
  unavailableReason: CartItemUnavailableReason | null;
}

export type CouponDiscountType = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_DELIVERY";

/** Backend coupon refusals (`coupons.calculator.ts`). */
export type CouponRejectionReason =
  | "COUPON_NOT_FOUND"
  | "COUPON_INACTIVE"
  | "COUPON_NOT_STARTED"
  | "COUPON_EXPIRED"
  | "COUPON_USAGE_LIMIT_REACHED"
  | "COUPON_PER_USER_LIMIT_REACHED"
  | "COUPON_MIN_ORDER_NOT_MET";

/**
 * The coupon attached to the cart (backend `CartCouponResponse`). `INVALID` means it stopped applying
 * after it was added; it stays attached until removed, and checkout refuses it.
 */
export interface CartCoupon {
  code: string;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number | null;
  status: "APPLIED" | "INVALID";
  discountAmount: number;
  freeDelivery: boolean;
  reason: CouponRejectionReason | null;
  message: string | null;
  shortfallAmount: number | null;
}

export interface Cart {
  id: string;
  items: CartItem[];
  summary: {
    totalItems: number;
    /** Products after product discounts. */
    totalPrice: number;
    /** The applied coupon's discount; 0 without a valid coupon. */
    couponDiscount: number;
    /** `totalPrice − couponDiscount`; delivery and points are priced at checkout. */
    total: number;
  };
  coupon: CartCoupon | null;
}
