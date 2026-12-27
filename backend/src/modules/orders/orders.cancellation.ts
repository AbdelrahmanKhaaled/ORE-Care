import { OrderStatus } from '../../generated/prisma/enums.js';

/**
 * Order cancellation rules, taken from docs/legal/ORE_Care_Policies_KSA.docx, section 5 (Cancellation Policy):
 *  5.1 before the order is handed to the shipping company the customer may cancel without any fee, through the account or
 *      customer service; 5.2 once it has left for delivery it cannot be cancelled directly (the return right applies);
 *  5.3 delay of more than 21 days; 5.4 the store may cancel for: product unavailable, an obvious price/product-data
 *      error, suspected fraud, or the customer cannot be reached to confirm the order.
 */
export const CancelReasonCode = {
  /** 5.1: the customer cancels before shipping (account or customer service). */
  CUSTOMER_REQUEST: 'CUSTOMER_REQUEST',
  /** 5.3: delivery delayed more than 21 days. Recorded by an administrator; see docs/api/orders.md for the limits. */
  LATE_DELIVERY: 'LATE_DELIVERY',
  /** 5.4: the product is not available. */
  PRODUCT_UNAVAILABLE: 'PRODUCT_UNAVAILABLE',
  /** 5.4: an obvious error in the price or the product data. */
  PRICE_OR_DATA_ERROR: 'PRICE_OR_DATA_ERROR',
  /** 5.4: suspected fraud. */
  SUSPECTED_FRAUD: 'SUSPECTED_FRAUD',
  /** 5.4: the customer could not be reached to confirm the order. */
  CUSTOMER_UNREACHABLE: 'CUSTOMER_UNREACHABLE',
} as const;
export type CancelReasonCode = (typeof CancelReasonCode)[keyof typeof CancelReasonCode];

/** The customer's only ground is policy 5.1; the code is optional because 5.1 asks for no reason. */
export const CUSTOMER_CANCEL_REASON_CODES = [CancelReasonCode.CUSTOMER_REQUEST] as const;

/** Administrators record who or what caused the cancellation: every policy ground (5.1, 5.3, 5.4). */
export const ADMIN_CANCEL_REASON_CODES = Object.values(CancelReasonCode) as [CancelReasonCode, ...CancelReasonCode[]];

/**
 * Statuses from which an order can be cancelled (customer and administrator alike): the goods have not left the store.
 * READY_FOR_PICKUP, OUT_FOR_DELIVERY, DELIVERED and PICKED_UP are refused; CANCELLED is "already cancelled".
 */
export const CANCELLABLE_ORDER_STATUSES: OrderStatus[] = [OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PREPARING];

export const isCancellableStatus = (status: OrderStatus): boolean => CANCELLABLE_ORDER_STATUSES.includes(status);

/** Why a status is not cancellable, for the 409 `details.reason`. */
export function notCancellableReason(status: OrderStatus): 'ORDER_ALREADY_CANCELLED' | 'ORDER_LEFT_THE_STORE' | 'ORDER_COMPLETED' {
  if (status === OrderStatus.CANCELLED) return 'ORDER_ALREADY_CANCELLED';
  if (status === OrderStatus.DELIVERED || status === OrderStatus.PICKED_UP) return 'ORDER_COMPLETED';
  return 'ORDER_LEFT_THE_STORE';
}

/** Localized labels and policy references of every supported cancellation reason (served to the dashboard; never invented). */
export const CANCEL_REASON_DETAILS: Record<CancelReasonCode, { label: { en: string; ar: string }; policy: string; requiresNote: boolean }> = {
  CUSTOMER_REQUEST: { label: { en: 'Customer request', ar: 'بناءً على طلب العميل' }, policy: '5.1', requiresNote: false },
  LATE_DELIVERY: { label: { en: 'Delivery delayed more than 21 days', ar: 'تأخر التسليم أكثر من 21 يومًا' }, policy: '5.3 / 4.3', requiresNote: false },
  PRODUCT_UNAVAILABLE: { label: { en: 'Product unavailable', ar: 'المنتج غير متوفر' }, policy: '5.4', requiresNote: false },
  PRICE_OR_DATA_ERROR: { label: { en: 'Obvious price or product data error', ar: 'خطأ ظاهر في السعر أو بيانات المنتج' }, policy: '5.4', requiresNote: false },
  SUSPECTED_FRAUD: { label: { en: 'Suspected fraud', ar: 'الاشتباه بالاحتيال' }, policy: '5.4', requiresNote: false },
  CUSTOMER_UNREACHABLE: { label: { en: 'Customer could not be reached', ar: 'تعذر التواصل مع العميل' }, policy: '5.4', requiresNote: false },
};

/** The administrator cancellation reasons in the API shape (GET /admin/orders/cancellation-reasons). */
export function adminCancellationReasons() {
  return ADMIN_CANCEL_REASON_CODES.map((code) => ({ code, ...CANCEL_REASON_DETAILS[code] }));
}
