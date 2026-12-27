import type {
  FulfillmentType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../../generated/prisma/enums.js';
import type { CheckoutCouponResponse } from '../coupons/coupons.types.js';
import type { CheckoutLoyaltyQuote } from '../loyalty/loyalty.types.js';
import type { ShippingRule } from '../settings/shipping-pricing.js';

export interface OrderPaymentSummary {
  method: PaymentMethod;
  status: PaymentStatus;
  amount: number;
  paidAt: Date | string | null;
}

export interface OrderSummaryResponse {
  fulfillmentType: FulfillmentType;
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: number;
  currency: string;
  itemCount: number;
  customerName: string;
  customerPhone: string;
  paymentMethod: PaymentMethod | null;
  paymentStatus: PaymentStatus | null;
  placedAt: Date | string;
  /** The first few lines, for thumbnails. */
  itemPreviews: Array<{ productName: string; imageUrl: string | null }>;
}

export interface OrderReviewSummary {
  rating: number;
  comment: string | null;
  createdAt: Date | string;
}

export interface OrderItemResponse {
  id: string;
  productId: string | null;
  productName: string;
  brandName: string;
  sku: string;
  sizeLabel: string | null;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  /** The customer's review of this product written from this order; null once replaced by a later order's review. */
  review: OrderItemReview | null;
}

export interface OrderItemReview {
  rating: number;
  comment: string | null;
  createdAt: Date | string;
}

export interface OrderAddressSnapshot {
  recipientName: string;
  recipientPhone: string;
  cityName: string;
  areaName: string;
  street: string;
  building: string;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  shortAddress: string | null;
}

export interface OrderStatusHistoryEntry {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: Date | string;
}

export interface OrderCouponSnapshot {
  code: string;
  /** Everything the coupon saved on this order: product discount plus any waived delivery fee. */
  discountAmount: number;
}

export interface OrderTimelineEntryResponse {
  type: string;
  status: OrderStatus;
  fromStatus: OrderStatus | null;
  label: { en: string; ar: string };
  note: string | null;
  occurredAt: Date | string;
  expectedDeliveryDate?: string | null;
}

export interface OrderTrackingResponse {
  carrier: string;
  status: string | null;
  /** Administrators only (null for customers). */
  rawStatus: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  expectedDelivery: { date: string; kind: string | null } | null;
  expectedDeliveryRaw: string | null;
  handedOverAt: Date | string | null;
  deliveredAt: Date | string | null;
  lastEventAt: Date | string | null;
  exception: { reason: string; at: Date | string | null } | null;
}

export interface OrderCompletionResponse {
  /** NOT_RECEIVED | AWAITING_CONFIRMATION (24-hour window open) | COMPLETED | DELIVERED_LEGACY (delivered before automatic completion existed). */
  state: 'NOT_RECEIVED' | 'AWAITING_CONFIRMATION' | 'COMPLETED' | 'DELIVERED_LEGACY';
  receivedAt: Date | string | null;
  receiptConfirmedAt: Date | string | null;
  autoCompleteDueAt: Date | string | null;
  completedAt: Date | string | null;
  source: string | null;
}

export interface OrderDetailResponse {
  /** Localized label of the current status. */
  statusLabel: { en: string; ar: string };
  /** Sanitized chronological timeline: status changes and customer-facing lifecycle events (customer notes only). */
  timeline: OrderTimelineEntryResponse[];
  /** Administrators only: every order event with source, actor, internal note, reason code and references. */
  operationalTimeline?: unknown[];
  /** Calendar date (YYYY-MM-DD) announced by the carrier; null when the carrier returned none (never estimated locally). */
  expectedDeliveryDate: string | null;
  /** Carrier tracking (delivery orders with a shipment record). */
  tracking: OrderTrackingResponse | null;
  completion: OrderCompletionResponse;
  /** Whether POST /orders/:id/received is available now. */
  canConfirmReceipt: boolean;
  pickup: {
    branchId: string; branchName: string;
    /** Address of the collection branch ('' only when the branch has none; never invented). Kept for existing clients. */
    branchAddress: string;
    /** Live INBUCO branch record: every part is null when missing. `fullAddress` joins address, district and city. */
    branch: { id: string; name: string; address: string | null; fullAddress: string | null; district: string | null; city: string | null; phone: string | null };
    pickupCode: string;
    estimatedReadyAt: Date | string | null; readyAt: Date | string | null; pickedUpAt: Date | string | null } | null;
  /**
   * INBUCO ERP approval of the order (INBUCO `order.confirmed`): PENDING until received, then APPROVED. An administrator can
   * move a CONFIRMED order to PREPARING only once it is APPROVED; receiving it never moves the order. null before confirmation.
   */
  erpApproval: { status: 'PENDING' | 'APPROVED'; approvedAt: Date | string | null; invoiceNumber: string | null } | null;
  /** A DELIVERED / PICKED_UP, paid order that still has units no refund request claims (see POST /orders/:id/refund-requests). */
  canRequestRefund: boolean;
  erpStatus: { status: string; attempts: number; lastError: string | null; acceptedAt: Date | string | null;
    /** INBUCO's own answer to the latest submission (PROCESSED / FAILED / IGNORED), when one was received. */
    providerStatus: string | null;
    /** Outgoing order.cancelled (admin cancelled an INBUCO-accepted order): PROCESSING / SUCCEEDED / FAILED / UNKNOWN. */
    cancelStatus: string | null; cancelLastError: string | null } | null;
  shipment: { id: string; provider: string; externalId: string | null; barcode: string | null; invoice: string | null;
    trackingUrl: string | null; providerStatus: string | null; operationStatus: string;
    /** Last time GET /packages/status was read, when the package was created at Logestechs, and the last provider error. */
    statusSyncedAt: Date | string | null; providerCreatedAt: Date | string | null; createAttempts: number; lastError: string | null;
    /** Provider cancellation (PUT /packages/cancel) state: null until attempted, then PROCESSING / SUCCEEDED / FAILED / UNKNOWN. */
    cancelStatus: string | null; cancelledAt: Date | string | null; cancelLastError: string | null;
    cost: number | null; cod: number | null;
    /** Admin-entered shipment reference (4 letters + 4 digits). */
    reference: string | null;
    /** Semantic carrier status (logestechs-status-mapping.ts), first carrier possession, carrier delivery, expected delivery date. */
    normalizedStatus?: string | null; handedOverAt?: Date | string | null; deliveredAt?: Date | string | null; expectedDeliveryDate?: string | null;
    /** Administrators only (null for customers): operational exception needing action. */
    exceptionReason?: string | null;
    quote: ShipmentQuoteSummary | null } | null;
  returnRequest: { id: string; status: string; reasonCode: string | null; resolution: string; shippingBearer: string | null; reason: string; reviewNote: string | null; createdAt: Date | string } | null;
  canRequestReturn: boolean;
  id: string;
  orderNumber: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  currency: string;
  subtotalAmount: number;
  /** Coupon discount on the products. */
  discountAmount: number;
  /** Delivery fee charged (after a free-delivery coupon). */
  deliveryFee: number;
  /** Cash-on-delivery fee (5.00 SAR on delivery COD orders, applied at confirmation); included in totalAmount. */
  codFee: number;
  /** The coupon as charged when the order was placed; independent of later coupon edits. */
  coupon: OrderCouponSnapshot | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: number;
  /** Points credited when the order was delivered (0 until then). */
  loyaltyPointsEarned: number;
  totalAmount: number;
  customer: {
    name: string;
    phone: string;
    email: string | null;
  };
  notes: string | null;
  deliveryAddress: OrderAddressSnapshot | null;
  payment: OrderPaymentSummary | null;
  items: OrderItemResponse[];
  statusHistory: OrderStatusHistoryEntry[];
  placedAt: Date | string;
  completedAt: Date | string | null;
  cancelledAt: Date | string | null;
  cancelReason: string | null;
  /** Whether the customer may cancel it now (`POST /orders/:id/cancel`). */
  canCancel: boolean;
  /** Set once the order is cancelled. */
  cancellation: {
    reasonCode: string | null;
    reason: string | null;
    cancelledAt: Date | string | null;
    /** A collected payment exists that must be paid back by the refund flow (not done by cancellation). */
    refundRequired: boolean;
  } | null;
  /** Whether the customer may rate it now (`POST /orders/:id/review`). */
  canReview: boolean;
  review: OrderReviewSummary | null;
}

export interface OrderProductRatingInput {
  productId: string;
  rating: number;
  comment?: string;
}

/** Per-product `items`, or the older order-wide `rating` / `comment` applied to every product. */
export interface CreateOrderReviewInput {
  items?: OrderProductRatingInput[];
  rating?: number;
  comment?: string;
}

export type ReorderItemStatus = 'ADDED' | 'PARTIAL' | 'UNAVAILABLE' | 'OUT_OF_STOCK';

export interface ReorderItemResult {
  orderItemId: string;
  productName: string;
  sizeLabel: string | null;
  status: ReorderItemStatus;
  requestedQuantity: number;
  addedQuantity: number;
  /** What the customer paid per unit on the original order. */
  previousUnitPrice: number;
  /** Today's price, which the cart and the new order charge; null when the product can't be added. */
  currentUnitPrice: number | null;
}

export interface ReorderResponse<TCart = unknown> {
  cart: TCart;
  items: ReorderItemResult[];
  /** Number of lines whose current price differs from what was paid. */
  priceChangedCount: number;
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

/** What `POST /orders` would charge right now; nothing is persisted. */
export interface OrderPreviewResponse {
  currency: string;
  fulfillmentType: FulfillmentType;
  paymentMethods: PaymentMethod[];
  itemCount: number;
  subtotalAmount: number;
  /** Coupon discount on the products. */
  discountAmount: number;
  /** Delivery fee charged (after a free-delivery coupon). */
  deliveryFee: number;
  /** How `deliveryFee` was priced from the current shipping settings (additive, informational). */
  shipping: CheckoutShippingQuote;
  coupon: CheckoutCouponResponse | null;
  loyaltyDiscountAmount: number;
  totalAmount: number;
  loyalty: CheckoutLoyaltyQuote;
  deliveryAddress: OrderAddressSnapshot | null;
  items: OrderPreviewItem[];
}

export interface CheckoutShippingQuote {
  /** Shipping fee from the settings for this order (0 at/above the threshold and for pickup), before any coupon. */
  fee: number;
  /** What is actually charged: `fee` minus a free-delivery coupon; always equals `deliveryFee`. */
  chargedFee: number;
  freeShippingThreshold: number;
  /** The amount compared with the threshold: the products subtotal (`subtotalAmount`). */
  qualifyingAmount: number;
  /** How much more qualifying amount gives free shipping; 0 once reached and for pickup. */
  remainingForFreeShipping: number;
  freeShippingApplied: boolean;
  rule: ShippingRule;
}

export interface PaginatedOrdersResponse {
  items: OrderSummaryResponse[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CreateOrderInput {
  fulfillmentType?: FulfillmentType;
  addressId?: string;
  notes?: string;
  /** Points the customer wants to spend; validated against their live balance server-side. */
  loyaltyPoints?: number;
  /**
   * The coupon code the customer saw on the checkout page (null = none). When given, the order is
   * refused with COUPON_CHANGED if the cart's coupon differs, so a stale page never charges a surprise.
   */
  couponCode?: string | null;
}

export interface UpdateOrderStatusInput {
  status: OrderStatus;
  /** Customer-facing: stored with the transition, shown in tracking and sent in the notification. */
  note?: string;
  /** Operational text of a system-driven transition; stored for audit and never sent or shown to customers. */
  internalNote?: string;
}

/** Staff view of the stored Logestechs quote; the raw provider response is not exposed to the browser. */
export interface ShipmentQuoteSummary {
  status: 'VALID' | 'FAILED';
  /** VALID, owned by this order, matching its stored inputs and not expired. */
  usable: boolean;
  quotedAt: Date | string | null;
  expiresAt: Date | string | null;
  currency: string | null;
  lastError: string | null;
  configuration: unknown;
}
