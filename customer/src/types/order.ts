import type { Cart, CouponDiscountType } from "@/types/cart";
import type { CheckoutLoyaltyQuote } from "@/types/loyalty";

/** Shapes from the authenticated `/orders` endpoints (backend `orders.types.ts`). */
export type PaymentMethod = "CASH_ON_DELIVERY";
export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED" | "CANCELLED";
export type OrderStatus =
  | "PENDING"
  | "CONFIRMED"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "PICKED_UP"
  | "CANCELLED";

export interface OrderAddress {
  recipientName: string;
  recipientPhone: string;
  cityName: string;
  areaName: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  shortAddress?: string | null;
}

export interface OrderPreviewItem {
  productId: string | null;
  productName: string;
  brandName: string;
  sku: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

/** The coupon part of a checkout quote. */
export interface CheckoutCoupon {
  code: string;
  discountType: CouponDiscountType;
  discountAmount: number;
  deliveryDiscountAmount: number;
}

/** `POST /orders/preview`: what placing the order would charge right now. */
export interface OrderPreview {
  currency: string;
  fulfillmentType: "DELIVERY" | "PICKUP";
  paymentMethods: PaymentMethod[];
  itemCount: number;
  subtotalAmount: number;
  /** Coupon discount on the products. */
  discountAmount: number;
  /** Delivery fee charged, after a free-delivery coupon. */
  deliveryFee: number;
  coupon: CheckoutCoupon | null;
  loyaltyDiscountAmount: number;
  totalAmount: number;
  loyalty: CheckoutLoyaltyQuote;
  deliveryAddress: OrderAddress | null;
  items: OrderPreviewItem[];
}

export interface OrderItem extends OrderPreviewItem {
  id: string;
  /** The customer's review of this product written from this order; null once a later order's review replaced it. */
  review?: OrderReview | null;
}

/**
 * One status transition. `note` is the customer-facing note the admin entered with THIS transition
 * (internal/system notes are never returned); null or empty when there is none. Notes belong to their
 * own entry and are never merged into or replaced by later transitions.
 */
export interface OrderStatusHistoryEntry {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  /** When the transition happened. */
  createdAt: string;
}

/** Pickup branch as returned by `GET /orders/:id` (`pickup.branch`). Never invented: `address` may be null. */
export interface PickupBranch {
  id: string;
  name: string;
  address: string | null;
  fullAddress: string | null;
  district: string | null;
  city: string | null;
  phone: string | null;
}

export type RefundReasonCode = "CHANGE_OF_MIND" | "DEFECTIVE" | "DAMAGED" | "WRONG_ITEM";
export type RefundRequestStatus = "REQUESTED" | "APPROVED" | "REJECTED" | "PROCESSING" | "REFUNDED" | "FAILED" | "UNKNOWN";
export type RefundPayoutMethod = "IBAN" | "EWALLET";

export interface RefundEligibilityItem {
  orderItemId: string;
  productName: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  claimedQuantity: number;
  availableQuantity: number;
}

export interface RefundEligibility {
  eligible: boolean;
  reason: string | null;
  currency: string;
  paidAmount: number;
  refundableAmount: number;
  items: RefundEligibilityItem[];
}

export interface RefundRequestHistoryEntry {
  fromStatus: RefundRequestStatus | null;
  toStatus: RefundRequestStatus;
  /** Customer-facing note of this step. */
  note: string | null;
  createdAt: string;
}

/** Customer view of a refund request (`docs/api/refund-requests.md`). Never contains the payout destination. */
export interface RefundRequest {
  id: string;
  orderId: string;
  status: RefundRequestStatus;
  isFullRefund: boolean;
  reasonCode: RefundReasonCode | null;
  reason: string;
  requestedAmount: number;
  approvedAmount: number | null;
  currency: string;
  method: string;
  reviewNote: string | null;
  /** True only once the money was actually paid back (REFUNDED). APPROVED does not mean this. */
  moneyReturned: boolean;
  awaitingPayoutDetails: boolean;
  payoutMethod: RefundPayoutMethod | null;
  payoutMask: string | null;
  items: { orderItemId: string; productName: string; sizeLabel: string | null; imageUrl: string | null; quantity: number; unitPrice: number; amount: number }[];
  history: RefundRequestHistoryEntry[];
  createdAt: string;
  reviewedAt: string | null;
  processedAt: string | null;
}

/** `GET /orders/:id/refund-requests` */
export interface RefundRequestList {
  eligibility: RefundEligibility;
  requests: RefundRequest[];
}

export interface CreateRefundRequestInput {
  items: { orderItemId: string; quantity: number }[];
  reasonCode?: RefundReasonCode;
  reason: string;
}

export interface RefundPayoutInput {
  payoutMethod: RefundPayoutMethod;
  destination: string;
}

export interface OrderReview {
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface OrderDetail {
  pickup?: { branchId: string; branchName: string; /** '' when unknown; kept for compatibility, prefer `branch`. */ branchAddress: string; branch?: PickupBranch | null; pickupCode: string; estimatedReadyAt: string | null; readyAt: string | null; pickedUpAt: string | null } | null;
  erpStatus?: { status: string; attempts: number; lastError: string | null } | null;
  shipment?: { id: string; provider: string; externalId: string | null; barcode: string | null; invoice: string | null; providerStatus: string | null; operationStatus: string; cost: number | null; cod: number | null; trackingUrl: string | null } | null;
  returnRequest?: { id: string; status: string; reason: string; reviewNote: string | null; createdAt: string } | null;
  canRequestReturn?: boolean;
  /** Decided by the backend (DELIVERED / PICKED_UP, paid, something left to refund). */
  canRequestRefund?: boolean;

  id: string;
  orderNumber: string;
  status: OrderStatus;
  fulfillmentType: "DELIVERY" | "PICKUP";
  currency: string;
  subtotalAmount: number;
  discountAmount: number;
  deliveryFee: number;
  /** Cash-on-delivery fee added when the order is confirmed (included in the total); 0 otherwise. */
  codFee?: number;
  /** The coupon as charged when the order was placed. */
  coupon: { code: string; discountAmount: number } | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  /** Points credited when the order was delivered (0 until then). */
  loyaltyPointsEarned: number;
  totalAmount: number;
  notes: string | null;
  deliveryAddress: OrderAddress | null;
  payment: { method: PaymentMethod; status: PaymentStatus; amount: number; paidAt: string | null } | null;
  items: OrderItem[];
  statusHistory: OrderStatusHistoryEntry[];
  placedAt: string;
  completedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Decided by the backend: only then is Cancel offered. */
  canCancel: boolean;
  /** Decided by the backend: only then is Rate offered. */
  canReview: boolean;
  review: OrderReview | null;
  /** Carrier expected delivery date (YYYY-MM-DD), only when the carrier returned one (never estimated). */
  expectedDeliveryDate?: string | null;
  /** Carrier tracking of a delivery order (customer-safe fields). */
  tracking?: { carrier: string; status: string | null; trackingNumber: string | null; trackingUrl: string | null;
    expectedDelivery: { date: string; kind: string | null } | null; handedOverAt: string | null; deliveredAt: string | null } | null;
  /** Completion after delivery: confirm receipt or automatic completion 24 hours after the verified delivery. */
  completion?: { state: "NOT_RECEIVED" | "AWAITING_CONFIRMATION" | "COMPLETED" | "DELIVERED_LEGACY"; receivedAt: string | null;
    receiptConfirmedAt: string | null; autoCompleteDueAt: string | null; completedAt: string | null; source: string | null };
  /** Decided by the backend: only then is "Confirm I received my order" offered. */
  canConfirmReceipt?: boolean;
}

/** `GET /orders` row. */
export interface OrderSummary {
  fulfillmentType?: "DELIVERY" | "PICKUP";
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: number;
  currency: string;
  itemCount: number;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentStatus | null;
  placedAt: string;
  itemPreviews: { productName: string; imageUrl: string | null }[];
}

export type OrderScope = "current" | "past";

export interface OrderPage {
  items: OrderSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface OrderProductRating {
  productId: string;
  rating: number;
  comment?: string;
}

/** One rating per product of the order; each replaces the customer's earlier review of that product. */
export interface OrderReviewInput {
  items: OrderProductRating[];
}

export type ReorderItemStatus = "ADDED" | "PARTIAL" | "UNAVAILABLE" | "OUT_OF_STOCK";

export interface ReorderItemResult {
  orderItemId: string;
  productName: string;
  sizeLabel: string | null;
  status: ReorderItemStatus;
  requestedQuantity: number;
  addedQuantity: number;
  /** What was paid per unit on the original order. */
  previousUnitPrice: number;
  /** Today's price, charged by the cart and the new order. */
  currentUnitPrice: number | null;
}

/** `POST /orders/:id/reorder` */
export interface ReorderResult {
  cart: Cart;
  items: ReorderItemResult[];
  priceChangedCount: number;
}

export interface PlaceOrderInput {
  fulfillmentType?: "DELIVERY" | "PICKUP";
  addressId?: string;
  notes?: string;
  /** Points to spend; the backend checks them against the live balance. */
  loyaltyPoints?: number;
  /** The coupon shown on the page (null = none); the backend refuses the order if the cart's differs. */
  couponCode?: string | null;
}
