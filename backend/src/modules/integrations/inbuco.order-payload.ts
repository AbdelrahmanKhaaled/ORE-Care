import { AppError } from '../../common/errors/AppError.js';
import type { OrderDetail } from '../orders/orders.repository.js';

/**
 * INBUCO `order.created` (POST /api/v1/ecommerce/webhooks/{connectionId}), built ONLY from the fields of the INBUCO
 * Postman collection (docs/integrations/inbuco.postman_collection.json, "2. Orders -> INBUCO (webhook)"):
 *
 *   { event, order: { id, number, status, currency, total, customer: { name, email, phone },
 *     items: [{ product_id, sku, name, quantity, price }], shipping, discount, order_type, branch_id,
 *     payment_method, payment_status, created_at } }
 *
 * Values documented by the collection: status "paid", order_type "delivery", payment_method "online", payment_status "paid".
 *
 * ORE-Care extension (NOT in the INBUCO collection; isolated and documented in docs/integrations/inbuco-phase2.md):
 *   order.shipping_address — the stored delivery snapshot of a DELIVERY order, including `short_address` (the Saudi
 *   National Address short code / SPL, e.g. "ABCD1234"); null for pickup. It is additive: INBUCO may ignore it.
 *
 * `order.shipping` is the customer's stored shipping fee (orders.delivery_fee), fixed from the shipping settings when the
 * order was placed. It is never recalculated here and is never a carrier (Logestechs) cost.
 * Values the collection does NOT document are never guessed: they must be configured (see InbucoOrderValues) or the
 * submission is refused before anything is sent. `payment_status: "unpaid"` for cash on delivery is the agreed business rule.
 */
export interface InbucoOrderCreatedPayload {
  event: 'order.created';
  order: {
    id: string;
    number: string;
    status: string;
    currency: string;
    total: number;
    customer: { name: string; email: string | null; phone: string };
    items: { product_id: string; sku: string; name: string; quantity: number; price: number }[];
    shipping: number;
    /** ORE-Care extension: see above. */
    shipping_address: InbucoShippingAddress | null;
    discount: number;
    order_type: string;
    branch_id: string;
    payment_method: string;
    payment_status: string;
    created_at: string;
  };
}

/** The stored delivery destination of the order (order_deliveries snapshot), sent as `order.shipping_address`. */
export interface InbucoShippingAddress {
  recipient_name: string;
  recipient_phone: string;
  city: string;
  district: string | null;
  street: string | null;
  building: string | null;
  floor: string | null;
  apartment: string | null;
  landmark: string | null;
  /** Saudi National Address short code (SPL), 4 letters + 4 digits; null only for orders placed before it was required. */
  short_address: string | null;
}

/** Provider strings for cases the INBUCO collection does not document. Unset = the case is refused (contract gap). */
export interface InbucoOrderValues {
  /** `payment_method` for cash on delivery (collection only shows "online"). INBUCO_COD_PAYMENT_METHOD. */
  codPaymentMethod?: string;
  /** `order.status` for an order that is not paid yet (collection only shows "paid"). INBUCO_UNPAID_ORDER_STATUS. */
  unpaidOrderStatus?: string;
  /** `order_type` for branch pickup (collection only shows "delivery"). INBUCO_PICKUP_ORDER_TYPE. */
  pickupOrderType?: string;
}

export function inbucoOrderValuesFromEnv(source: NodeJS.ProcessEnv = process.env): InbucoOrderValues {
  const read = (key: string) => source[key]?.trim() || undefined;
  return {
    codPaymentMethod: read('INBUCO_COD_PAYMENT_METHOD'),
    unpaidOrderStatus: read('INBUCO_UNPAID_ORDER_STATUS'),
    pickupOrderType: read('INBUCO_PICKUP_ORDER_TYPE'),
  };
}

/** Documented by the collection. */
const DOCUMENTED = { paid: 'paid', online: 'online', delivery: 'delivery' } as const;
/** Agreed business rule (not shown in the collection, which only has a paid example). */
export const UNPAID_PAYMENT_STATUS = 'unpaid';
/** Fixed cash-on-delivery fee for delivery orders, in SAR. Stored separately in `orders.cod_fee`. */
export const COD_FEE_SAR = 5;

const cents = (value: unknown) => Math.round(Number(value ?? 0) * 100);
const money = (value: unknown) => cents(value) / 100;

const blankToNull = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

/** The delivery snapshot taken when the order was placed: never the customer's current (editable) address book entry. */
export function shippingAddressOf(order: Pick<OrderDetail, 'fulfillmentType' | 'delivery'>): InbucoShippingAddress | null {
  if (order.fulfillmentType !== 'DELIVERY' || !order.delivery) return null;
  const delivery = order.delivery;
  return {
    recipient_name: delivery.recipientName,
    recipient_phone: delivery.recipientPhone,
    city: delivery.cityName,
    district: blankToNull(delivery.areaName),
    street: blankToNull(delivery.street),
    building: blankToNull(delivery.building),
    floor: blankToNull(delivery.floor),
    apartment: blankToNull(delivery.apartment),
    landmark: blankToNull(delivery.landmark),
    short_address: blankToNull(delivery.shortAddress)?.toUpperCase() ?? null,
  };
}

const contractGap = (what: string, envKey: string) =>
  AppError.serviceUnavailable(
    `INBUCO does not document ${what}; set ${envKey} to the value INBUCO confirms before confirming this order`,
    { reason: 'INBUCO_CONTRACT_GAP', setting: envKey, outcome: 'FAILED' },
  );

export interface PaymentMapping {
  status: string;
  payment_method: string;
  payment_status: string;
}

/**
 * Cash on delivery is ALWAYS unpaid at order.created time. An online payment counts as paid only when a real payment
 * confirmation set the payment to PAID; choosing an online method alone never produces "paid".
 */
export function mapPayment(payment: { method: string; status: string } | undefined, values: InbucoOrderValues): PaymentMapping {
  if (!payment) throw AppError.badRequest('The order has no payment record', { reason: 'INVALID_PAYMENT_STATE' });
  if (payment.method === 'CASH_ON_DELIVERY') {
    if (payment.status !== 'PENDING') {
      throw AppError.conflict(`A cash-on-delivery payment must be unpaid (PENDING) at confirmation; it is ${payment.status}`, { reason: 'INVALID_PAYMENT_STATE' });
    }
    if (!values.codPaymentMethod) throw contractGap('the cash-on-delivery payment_method value', 'INBUCO_COD_PAYMENT_METHOD');
    if (!values.unpaidOrderStatus) throw contractGap('the order status for unpaid orders', 'INBUCO_UNPAID_ORDER_STATUS');
    return { status: values.unpaidOrderStatus, payment_method: values.codPaymentMethod, payment_status: UNPAID_PAYMENT_STATUS };
  }
  if (payment.method === 'ONLINE') {
    if (payment.status !== 'PAID') {
      throw AppError.conflict('The online payment has not been confirmed as paid; the order cannot be sent as paid', { reason: 'INVALID_PAYMENT_STATE' });
    }
    return { status: DOCUMENTED.paid, payment_method: DOCUMENTED.online, payment_status: DOCUMENTED.paid };
  }
  throw AppError.badRequest(`Payment method ${payment.method} has no INBUCO mapping`, { reason: 'INVALID_PAYMENT_STATE' });
}

export function mapOrderType(fulfillmentType: string, values: InbucoOrderValues): string {
  if (fulfillmentType === 'DELIVERY') return DOCUMENTED.delivery;
  if (fulfillmentType === 'PICKUP') {
    if (!values.pickupOrderType) throw contractGap('the order_type value for branch pickup', 'INBUCO_PICKUP_ORDER_TYPE');
    return values.pickupOrderType;
  }
  throw AppError.badRequest(`Unsupported fulfilment type ${fulfillmentType}`);
}

/** A usable INBUCO branch id: present and not a placeholder given to pre-INBUCO (dummy) branches. */
export function isErpBranchId(value: string | null | undefined): value is string {
  return !!value && value.trim() !== '' && !value.startsWith('LEGACY-');
}

/**
 * Builds the payload from the stored order (the authoritative amounts; nothing is recalculated) and checks that those
 * amounts are internally consistent before they leave the system:
 *   sum(items) = subtotal,  total = subtotal - discount - loyalty discount + delivery fee + COD fee.
 */
export function buildOrderCreatedPayload(order: OrderDetail, branchErpId: string, values: InbucoOrderValues): InbucoOrderCreatedPayload {
  if (order.status !== 'PENDING') throw AppError.conflict('Only PENDING orders can be sent to INBUCO', { reason: 'INVALID_ORDER_STATE' });
  if (!isErpBranchId(branchErpId)) throw AppError.badRequest('The branch has no INBUCO branch id', { reason: 'MISSING_ERP_BRANCH_ID' });
  if (order.items.length === 0) throw AppError.badRequest('The order has no items', { reason: 'INVALID_ORDER_ITEM' });

  const items = order.items.map((item) => {
    const productId = item.product?.erpExternalId;
    if (!item.productId || !productId || productId.startsWith('LEGACY-')) {
      throw AppError.conflict(`"${item.productName}" is not an INBUCO product and cannot be sent`, { reason: 'INVALID_ORDER_ITEM', sku: item.sku });
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw AppError.conflict(`"${item.productName}" has an invalid quantity`, { reason: 'INVALID_ORDER_ITEM' });
    }
    if (!item.sku || cents(item.unitPrice) < 0) throw AppError.conflict(`"${item.productName}" has an invalid SKU or price`, { reason: 'INVALID_ORDER_ITEM' });
    return { product_id: productId, sku: item.sku, name: item.productName, quantity: item.quantity, price: money(item.unitPrice) };
  });

  const itemsCents = order.items.reduce((sum, item) => sum + cents(item.unitPrice) * item.quantity, 0);
  const discountCents = cents(order.discountAmount) + cents(order.loyaltyDiscountAmount);
  const expectedTotal = cents(order.subtotalAmount) - discountCents + cents(order.deliveryFee) + cents(order.codFee);
  if (itemsCents !== cents(order.subtotalAmount) || expectedTotal !== cents(order.totalAmount) || expectedTotal < 0) {
    throw AppError.conflict('The order amounts are inconsistent; the order cannot be sent to INBUCO', { reason: 'INVALID_FINANCIAL_VALUES' });
  }

  const payment = mapPayment(order.payments[0], values);
  return {
    event: 'order.created',
    order: {
      id: order.id,
      number: order.orderNumber,
      status: payment.status,
      currency: order.currency,
      total: money(order.totalAmount),
      customer: { name: order.customerName, email: order.user?.email ?? null, phone: order.customerPhone },
      items,
      shipping: money(order.deliveryFee),
      shipping_address: shippingAddressOf(order),
      discount: discountCents / 100,
      order_type: mapOrderType(order.fulfillmentType, values),
      branch_id: branchErpId,
      payment_method: payment.payment_method,
      payment_status: payment.payment_status,
      created_at: order.placedAt.toISOString(),
    },
  };
}
