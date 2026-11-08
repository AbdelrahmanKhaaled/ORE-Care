import { randomBytes } from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { resolveVariantPricing } from '../../common/utils/variant-pricing.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  FulfillmentType,
  InventoryMovementType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProductStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import type { OrderIntegration } from '../integrations/order-integration.service.js';
import type { CartLineOutcome, CartLineRequest, CartResponse } from '../cart/cart.types.js';
import type { CouponsService } from '../coupons/coupons.service.js';
import type { CheckoutCouponQuote } from '../coupons/coupons.types.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { LoyaltyService } from '../loyalty/loyalty.service.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import { buildOrderStatusNotification } from './orders.notifications.js';
import { isQuoteUsable, quoteExpiresAt } from '../integrations/shipping-quote.service.js';
import type {
  CheckoutAddress,
  CheckoutCartItem,
  OrderDetail,
  OrdersRepository,
  OrderSummary,
} from './orders.repository.js';
import type {
  CreateOrderInput,
  CreateOrderReviewInput,
  OrderDetailResponse,
  OrderPreviewResponse,
  OrderSummaryResponse,
  PaginatedOrdersResponse,
  ReorderItemResult,
  ReorderItemStatus,
  ReorderResponse,
  UpdateOrderStatusInput,
} from './orders.types.js';
import type { AdminOrderListQueryInput, OrderListQueryInput } from './orders.validation.js';

export const ORDER_CURRENCY = STORE_CURRENCY;

/**
 * Admin status transitions after confirmation (delivery fulfillment only).
 * PENDING -> CONFIRMED goes through the dedicated confirm flow (inventory deduction),
 * PENDING -> CANCELLED through customer cancellation.
 */
const ADMIN_STATUS_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  [OrderStatus.CONFIRMED]: OrderStatus.PREPARING,
  [OrderStatus.PREPARING]: OrderStatus.OUT_FOR_DELIVERY,
  [OrderStatus.OUT_FOR_DELIVERY]: OrderStatus.DELIVERED,
};

/** Orders still moving through fulfillment (`scope=current`). */
export const CURRENT_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
  OrderStatus.PREPARING,
  OrderStatus.READY_FOR_PICKUP,
  OrderStatus.OUT_FOR_DELIVERY,
];

/** Finished orders (`scope=past`). */
export const PAST_ORDER_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP, OrderStatus.CANCELLED];

/** Orders the customer received and may therefore rate. */
const REVIEWABLE_ORDER_STATUSES: OrderStatus[] = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

export interface OrderActor {
  id: string;
  role: string;
}

type UnavailableReason = 'UNAVAILABLE' | 'INSUFFICIENT_STOCK';

interface UnavailableCartItem {
  cartItemId: string;
  sku: string;
  reason: UnavailableReason;
  available?: number;
  requested?: number;
}

/** Saves the per-product reviews of an order rating (implemented by the reviews module). */
export interface OrderReviewWriter {
  replaceOrderItemReviews(
    userId: string,
    reviews: ReadonlyArray<{ orderItemId: string; productId: string; rating: number; comment: string | null }>,
    tx: Prisma.TransactionClient,
  ): Promise<void>;
}

/** Fills the customer's cart for a reorder (implemented by the cart module). */
export interface ReorderCart {
  addLines(
    userId: string,
    lines: ReadonlyArray<CartLineRequest>,
  ): Promise<{ cart: CartResponse; outcomes: Map<string, CartLineOutcome> }>;
}

export class OrdersService {
  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly inventoryService: InventoryService,
    private readonly loyaltyService: LoyaltyService,
    private readonly couponsService: CouponsService,
    private readonly notifications?: NotificationPublisher,
    private readonly reviews?: OrderReviewWriter,
    private readonly cart?: ReorderCart,
    private readonly integration?: OrderIntegration,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  /**
   * Creates a PENDING cash-on-delivery order from the user's cart.
   * Stock is validated but NOT deducted; deduction happens on admin confirmation.
   * Requested loyalty points and the cart's coupon are redeemed in the same transaction, so a failed
   * order never consumes either.
   */
  async createOrder(userId: string, input: CreateOrderInput): Promise<OrderDetailResponse> {
    const orderId = generateUuidV7();
    const orderNumber = generateOrderNumber();
    const {
      cart,
      address,
      lines,
      subtotalCents,
      baseDeliveryFeeCents,
      deliveryFeeCents,
      discountCents,
      coupon,
      loyalty,
      totalCents,
    } = await this.prepareCheckout(userId, input, orderId);

    const contact = await this.ordersRepository.getUserContact(userId);
    if (!contact) {
      throw AppError.unauthorized('User not found');
    }

    await this.ordersRepository.runInTransaction(async (tx) => {
      // Claiming the cart lines first makes a concurrent duplicate submission fail instead of
      // creating a second order from the same cart.
      const claimed = await this.ordersRepository.deleteCartItems(
        cart.id,
        cart.items.map((item) => item.id),
        tx,
      );
      if (claimed !== cart.items.length) {
        throw AppError.conflict('Your cart changed while the order was being placed. Please review your cart.', {
          reason: 'CART_CHANGED',
        });
      }

      await this.ordersRepository.createOrder(
        {
          id: orderId,
          orderNumber,
          userId,
          status: OrderStatus.PENDING,
          fulfillmentType: input.fulfillmentType ?? FulfillmentType.DELIVERY,
          currency: ORDER_CURRENCY,
          subtotalAmount: fromCents(subtotalCents),
          discountAmount: fromCents(discountCents),
          deliveryFee: fromCents(deliveryFeeCents),
          couponId: coupon?.couponId ?? null,
          couponCode: coupon?.code ?? null,
          loyaltyPointsRedeemed: loyalty.pointsApplied,
          loyaltyDiscountAmount: fromCents(loyalty.discountCents),
          totalAmount: fromCents(totalCents),
          customerName: contact.fullName,
          customerPhone: contact.phoneE164,
          notes: input.notes ?? null,
        },
        tx,
      );

      if (coupon) {
        await this.couponsService.redeemForOrder(
          {
            quote: coupon,
            cartId: cart.id,
            userId,
            orderId,
            subtotalCents,
            deliveryFeeCents: baseDeliveryFeeCents,
          },
          tx,
        );
      }

      await this.loyaltyService.redeemForOrder(
        { userId, orderId, orderNumber, points: loyalty.pointsApplied },
        tx,
      );

      await this.ordersRepository.createOrderItems(
        lines.map(({ lineTotalCents: _lineTotalCents, ...data }) => data),
        tx,
      );

      if (address) await this.ordersRepository.createOrderDelivery(
        {
          orderId,
          addressId: address.id,
          recipientName: address.recipientName,
          recipientPhone: address.recipientPhone,
          cityName: address.area.city.name,
          areaName: address.area.name,
          street: address.street,
          building: address.building,
          floor: address.floor,
          apartment: address.apartment,
          landmark: address.landmark,
          latitude: address.latitude,
          longitude: address.longitude,
        },
        tx,
      );

      await this.ordersRepository.createPaymentRecord(
        {
          id: generateUuidV7(),
          orderId,
          method: PaymentMethod.CASH_ON_DELIVERY,
          status: PaymentStatus.PENDING,
          amount: fromCents(totalCents),
          currency: ORDER_CURRENCY,
        },
        tx,
      );

      await this.ordersRepository.createStatusHistory(
        { id: generateUuidV7(), orderId, fromStatus: null, toStatus: OrderStatus.PENDING, changedBy: userId },
        tx,
      );
    });

    return this.respondAndNotify(orderId, OrderStatus.PENDING);
  }

  /**
   * Prices the current cart for delivery to the given address exactly as `createOrder` would,
   * applying the same cart and address checks, without creating anything.
   */
  async previewOrder(userId: string, input: CreateOrderInput): Promise<OrderPreviewResponse> {
    const { cart, address, lines, subtotalCents, deliveryFeeCents, discountCents, coupon, loyalty, totalCents } =
      await this.prepareCheckout(userId, input, generateUuidV7());
    const { discountCents: loyaltyDiscountCents, ...loyaltyQuote } = loyalty;

    return {
      currency: ORDER_CURRENCY,
      fulfillmentType: FulfillmentType.DELIVERY,
      paymentMethods: [PaymentMethod.CASH_ON_DELIVERY],
      itemCount: cart.items.reduce((sum, item) => sum + item.quantity, 0),
      subtotalAmount: subtotalCents / 100,
      discountAmount: discountCents / 100,
      deliveryFee: deliveryFeeCents / 100,
      coupon: coupon
        ? {
            code: coupon.code,
            discountType: coupon.discountType,
            discountAmount: coupon.discountCents / 100,
            deliveryDiscountAmount: coupon.deliveryDiscountCents / 100,
          }
        : null,
      loyaltyDiscountAmount: loyaltyDiscountCents / 100,
      totalAmount: totalCents / 100,
      loyalty: loyaltyQuote,
      deliveryAddress: address ? {
        recipientName: address.recipientName,
        recipientPhone: address.recipientPhone,
        cityName: address.area.city.name,
        areaName: address.area.name,
        street: address.street,
        building: address.building,
        floor: address.floor,
        apartment: address.apartment,
        landmark: address.landmark,
      } : null,
      items: lines.map((line) => ({
        variantId: line.variantId ?? null,
        productName: line.productName,
        brandName: line.brandName,
        sku: line.sku,
        sizeLabel: line.sizeLabel ?? null,
        imageUrl: line.imageUrl ?? null,
        unitPrice: Number(line.unitPrice),
        quantity: line.quantity,
        lineTotal: line.lineTotalCents / 100,
      })),
    };
  }

  async getMyOrders(userId: string, query: OrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getOrdersByUserId(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      ...(query.scope !== undefined && {
        statuses: query.scope === 'current' ? CURRENT_ORDER_STATUSES : PAST_ORDER_STATUSES,
      }),
    });
    return this.toPaginatedResponse(items, total, query);
  }

  /**
   * Customers can only read their own orders; admins can read any order.
   * Foreign orders are reported as not found so their existence is not revealed.
   */
  async getOrderDetails(actor: OrderActor, orderId: string): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);

    if (!order || (!isAdmin(actor) && order.userId !== actor.id)) {
      throw AppError.notFound('Order not found');
    }

    return this.toOrderDetailResponse(order);
  }

  /**
   * Cancels the user's own PENDING order. No inventory movement is created because
   * stock is only deducted on confirmation.
   */
  async cancelOrder(userId: string, orderId: string): Promise<OrderDetailResponse> {
    return this.cancelPendingOrder(orderId, userId, 'Cancelled by customer', userId);
  }

  async confirmReceipt(userId: string, orderId: string): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) throw AppError.notFound('Order not found');
    if (order.fulfillmentType !== FulfillmentType.DELIVERY || order.status !== OrderStatus.OUT_FOR_DELIVERY) {
      throw AppError.conflict('Only delivery orders currently out for delivery can be confirmed as received');
    }
    // A customer confirms receipt; they are not recorded as the cash collector.
    return this.updateOrderStatus(userId, orderId, { status: OrderStatus.DELIVERED, note: 'Customer confirmed receipt' }, null);
  }

  /**
   * Rates the user's own received order, once per order. Each product gets its own rating and
   * comment, saved as a verified review that replaces the customer's earlier review of that product.
   */
  async createOrderReview(userId: string, orderId: string, input: CreateOrderReviewInput): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) {
      throw AppError.notFound('Order not found');
    }
    if (order.orderReview) {
      throw AppError.conflict('You have already rated this order');
    }
    if (!REVIEWABLE_ORDER_STATUSES.includes(order.status)) {
      throw AppError.conflict(`Only delivered orders can be rated (current status: ${order.status})`);
    }

    // One order line per product; a product bought in two sizes is rated once.
    const orderItemByProduct = new Map<string, string>();
    for (const item of order.items) {
      if (item.productId && !orderItemByProduct.has(item.productId)) orderItemByProduct.set(item.productId, item.id);
    }

    const ratings = input.items ?? [...orderItemByProduct.keys()].map((productId) => ({
      productId,
      rating: input.rating ?? 0,
      comment: input.comment,
    }));
    if (input.items) assertEveryProductRated(input.items, orderItemByProduct);

    const orderRating =
      input.rating ?? Math.round(ratings.reduce((sum, entry) => sum + entry.rating, 0) / Math.max(1, ratings.length));

    try {
      await this.ordersRepository.runInTransaction(async (tx) => {
        await this.ordersRepository.createOrderReview(
          {
            id: generateUuidV7(),
            orderId,
            userId,
            rating: orderRating,
            comment: input.items ? null : (input.comment ?? null),
          },
          tx,
        );
        await this.reviews?.replaceOrderItemReviews(
          userId,
          ratings.map((entry) => ({
            orderItemId: orderItemByProduct.get(entry.productId) ?? '',
            productId: entry.productId,
            rating: entry.rating,
            comment: entry.comment ?? null,
          })),
          tx,
        );
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('You have already rated this order');
      }
      throw error;
    }

    return this.toOrderDetailResponse(await this.getOrderOrFail(orderId));
  }

  /**
   * Puts the products of one of the user's orders back in their cart, so it can be checked out
   * again. Lines are charged at today's prices (the cart never keeps old prices); products no
   * longer sold are skipped and quantities are capped by stock. Fails only if nothing could be added.
   */
  async reorder(userId: string, orderId: string): Promise<ReorderResponse<CartResponse>> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order || order.userId !== userId) {
      throw AppError.notFound('Order not found');
    }
    if (!this.cart) {
      throw AppError.serviceUnavailable('Reordering is not available right now');
    }

    const lines = order.items.flatMap((item) => (item.variantId ? [{ variantId: item.variantId, quantity: item.quantity }] : []));
    const { cart, outcomes } = await this.cart.addLines(userId, lines);

    // Several order lines of one variant share its outcome, filled in order.
    const remaining = new Map([...outcomes].map(([variantId, outcome]) => [variantId, outcome.added]));
    const items: ReorderItemResult[] = order.items.map((item) => {
      const outcome = item.variantId ? outcomes.get(item.variantId) : undefined;
      const left = item.variantId ? (remaining.get(item.variantId) ?? 0) : 0;
      const addedQuantity = Math.min(left, item.quantity);
      if (item.variantId) remaining.set(item.variantId, left - addedQuantity);

      const cartLine = item.variantId ? cart.items.find((line) => line.variantId === item.variantId) : undefined;
      const status: ReorderItemStatus =
        !outcome || outcome.reason === 'UNAVAILABLE'
          ? 'UNAVAILABLE'
          : addedQuantity === 0
            ? 'OUT_OF_STOCK'
            : addedQuantity < item.quantity
              ? 'PARTIAL'
              : 'ADDED';

      return {
        orderItemId: item.id,
        productName: item.productName,
        sizeLabel: item.sizeLabel,
        status,
        requestedQuantity: item.quantity,
        addedQuantity,
        previousUnitPrice: Number(item.unitPrice),
        currentUnitPrice: status === 'UNAVAILABLE' ? null : (cartLine?.unitPrice ?? null),
      };
    });

    if (items.every((item) => item.addedQuantity === 0)) {
      throw AppError.conflict('None of the products from this order can be added to your cart right now', { items });
    }

    const priceChangedCount = items.filter(
      (item) =>
        item.addedQuantity > 0 &&
        item.currentUnitPrice !== null &&
        Math.round(item.currentUnitPrice * 100) !== Math.round(item.previousUnitPrice * 100),
    ).length;

    return { cart, items, priceChangedCount };
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async getAllOrders(query: AdminOrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getAllOrders({
      status: query.status,
      fulfillmentType: query.fulfillmentType,
      search: query.search,
      placedFrom: query.from,
      placedTo: query.to,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return this.toPaginatedResponse(items, total, query);
  }

  /**
   * Confirms a PENDING order and deducts stock for every item (SALE movements),
   * all in one transaction. Any stock shortage rolls back the whole confirmation.
   */
  async configurePickup(orderId: string, input: { branchId: string; estimatedReadyAt?: Date }): Promise<OrderDetailResponse> {
    const branch = await this.ordersRepository.getBranch(input.branchId);
    if (!branch) throw AppError.badRequest('Select an active pickup branch');
    await this.ordersRepository.runInTransaction(async (tx) => {
      const affected = await this.ordersRepository.updateOrderStatus(orderId, OrderStatus.PENDING, { status: OrderStatus.PENDING }, tx);
      if (!affected) throw AppError.conflict('Only PENDING orders can change pickup information');
      const order = await this.ordersRepository.getOrderById(orderId, tx);
      if (!order || order.fulfillmentType !== FulfillmentType.PICKUP) throw AppError.badRequest('This is not a pickup order');
      if (order.erpSubmission && ['PROCESSING', 'SUCCEEDED', 'UNKNOWN'].includes(order.erpSubmission.status)) {
        throw AppError.conflict('Pickup information is frozen while ERP submission is in progress or accepted');
      }
      await this.ordersRepository.savePickup({ orderId, branchId: branch.id, branchName: branch.name,
        branchAddress: branch.addressLine, pickupCode: order.pickup?.pickupCode ?? randomBytes(4).toString('hex').toUpperCase(),
        estimatedReadyAt: input.estimatedReadyAt ?? null }, tx);
    });
    return this.toOrderDetailResponse(await this.getOrderOrFail(orderId));
  }

  listPickupBranches() { return this.ordersRepository.listBranches(); }

  async confirmOrder(adminId: string, orderId: string): Promise<OrderDetailResponse> {
    const pending = await this.ordersRepository.getOrderById(orderId);
    if (!pending) throw AppError.notFound('Order not found');
    if (pending.status !== OrderStatus.PENDING) throw AppError.conflict('Only PENDING orders can be confirmed');
    for (const item of pending.items) {
      if (!item.variantId) throw AppError.conflict(`Product for SKU ${item.sku} no longer exists`);
      let stock;
      try { stock = await this.inventoryService.getVariantInventory(item.variantId); }
      catch (error) {
        if (error instanceof AppError && error.statusCode === 404) throw AppError.conflict(`Product for SKU ${item.sku} is no longer available`);
        throw error;
      }
      if (stock.quantityOnHand < item.quantity) throw AppError.conflict(`Insufficient stock for SKU ${item.sku}`, {
        available: stock.quantityOnHand, requested: item.quantity,
      });
    }
    if (!this.integration) throw AppError.serviceUnavailable('Order ERP integration is not configured');
    await this.integration.confirm(pending);
    try {
      await this.ordersRepository.runInTransaction(async (tx) => {
        const order = await this.ordersRepository.getOrderById(orderId, tx);

        if (!order) {
          throw AppError.notFound('Order not found');
        }

        if (order.status !== OrderStatus.PENDING) {
          throw AppError.conflict(`Only PENDING orders can be confirmed (current status: ${order.status})`);
        }

        // Claim the transition first so a concurrent confirmation cannot deduct stock twice.
        await this.transitionOrThrow(orderId, OrderStatus.PENDING, { status: OrderStatus.CONFIRMED }, tx);

        for (const item of order.items) {
          await this.deductStockForItem(order.orderNumber, orderId, adminId, item, tx);
        }

        await this.ordersRepository.clearErpError(orderId, tx);
        await this.ordersRepository.createStatusHistory(
          {
            id: generateUuidV7(),
            orderId,
            fromStatus: OrderStatus.PENDING,
            toStatus: OrderStatus.CONFIRMED,
            changedBy: adminId,
          },
          tx,
        );
      });

    } catch (error) {
      if ((await this.ordersRepository.getOrderById(orderId))?.status !== OrderStatus.PENDING) throw error;
      const accepted = await this.ordersRepository.recordLocalConfirmationFailure(orderId);
      if (accepted) throw AppError.serviceUnavailable('ERP accepted the order, but local confirmation failed. Retry this order to finish local confirmation without resubmitting to ERP.', {
        reason: 'ERP_ACCEPTED_LOCAL_CONFIRMATION_FAILED',
      });
      throw error;
    }

    return this.respondAndNotify(orderId, OrderStatus.CONFIRMED);
  }

  /**
   * Cancels any customer's PENDING order on their behalf. Confirmed orders have already
   * deducted stock, so they cannot be cancelled here.
   */
  async cancelOrderAsAdmin(adminId: string, orderId: string, note?: string): Promise<OrderDetailResponse> {
    return this.cancelPendingOrder(orderId, adminId, note ?? 'Cancelled by admin');
  }

  /**
   * Advances a confirmed order along the delivery lifecycle.
   * Reaching DELIVERED marks the cash-on-delivery payment as PAID.
   */
  async updateOrderStatus(
    adminId: string,
    orderId: string,
    input: UpdateOrderStatusInput,
    paymentCollectorId: string | null = adminId,
  ): Promise<OrderDetailResponse> {
    if (input.status === OrderStatus.OUT_FOR_DELIVERY) {
      const order = await this.getOrderOrFail(orderId);
      if (order.fulfillmentType !== FulfillmentType.DELIVERY || order.status !== OrderStatus.PREPARING) {
        throw AppError.conflict('Only preparing delivery orders can be dispatched');
      }
      if (!this.integration) throw AppError.serviceUnavailable('Shipment integration is not configured');
      await this.integration.ensureShipment(order);
    }
    await this.ordersRepository.runInTransaction(async (tx) => {
      const order = await this.ordersRepository.getOrderById(orderId, tx);

      if (!order) {
        throw AppError.notFound('Order not found');
      }

      const transitions = order.fulfillmentType === FulfillmentType.PICKUP
        ? { CONFIRMED: OrderStatus.PREPARING, PREPARING: OrderStatus.READY_FOR_PICKUP, READY_FOR_PICKUP: OrderStatus.PICKED_UP }
        : ADMIN_STATUS_TRANSITIONS;
      const next = (transitions as Partial<Record<OrderStatus, OrderStatus>>)[order.status];
      if (next !== input.status) {
        const hint =
          order.status === OrderStatus.PENDING && input.status === OrderStatus.CONFIRMED
            ? ' Use PATCH /orders/:id/confirm to confirm an order.'
            : '';
        throw AppError.conflict(`Invalid status transition from ${order.status} to ${input.status}.${hint}`, {
          currentStatus: order.status,
          allowedNextStatus: next ?? null,
        });
      }

      const now = new Date();
      const isDelivered = input.status === OrderStatus.DELIVERED || input.status === OrderStatus.PICKED_UP;

      await this.transitionOrThrow(
        orderId,
        order.status,
        { status: input.status, ...(isDelivered && { completedAt: now }) },
        tx,
      );

      if (input.status === OrderStatus.READY_FOR_PICKUP) {
        await this.ordersRepository.updatePickup(orderId, { readyAt: now }, tx);
      }
      if (input.status === OrderStatus.PICKED_UP) {
        await this.ordersRepository.updatePickup(orderId, { pickedUpAt: now }, tx);
      }
      if (input.status === OrderStatus.OUT_FOR_DELIVERY) {
        await this.ordersRepository.updateOrderDelivery(orderId, { dispatchedAt: now }, tx);
      }

      if (isDelivered) {
        await this.ordersRepository.updateOrderDelivery(orderId, { deliveredAt: now }, tx);
        await this.ordersRepository.updateOrderPayments(
          orderId,
          PaymentStatus.PENDING,
          { status: PaymentStatus.PAID, paidAt: now, collectedBy: paymentCollectorId },
          tx,
        );
        await this.loyaltyService.awardForDeliveredOrder(order, adminId, tx);
      }

      await this.ordersRepository.createStatusHistory(
        {
          id: generateUuidV7(),
          orderId,
          fromStatus: order.status,
          toStatus: input.status,
          note: input.note ?? null,
          changedBy: adminId,
        },
        tx,
      );
    });

    return this.respondAndNotify(orderId, input.status);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * PENDING -> CANCELLED. No inventory movement is created because stock is only
   * deducted on confirmation. Loyalty points spent on the order are returned and the coupon use
   * is given back. `ownerId` restricts the order to one customer.
   */
  private async cancelPendingOrder(
    orderId: string,
    actorId: string,
    reason: string,
    ownerId?: string,
  ): Promise<OrderDetailResponse> {
    await this.ordersRepository.runInTransaction(async (tx) => {
      // Same lock order as integration/configuration, before reading submission state.
      await this.ordersRepository.updateOrderStatus(orderId, OrderStatus.PENDING, { status: OrderStatus.PENDING }, tx);
      const order = await this.ordersRepository.getOrderById(orderId, tx);

      if (!order || (ownerId !== undefined && order.userId !== ownerId)) {
        throw AppError.notFound('Order not found');
      }

      if (order.status !== OrderStatus.PENDING) {
        throw AppError.conflict(`Only PENDING orders can be cancelled (current status: ${order.status})`);
      }

      if (order.erpSubmission && ['PROCESSING', 'SUCCEEDED', 'UNKNOWN'].includes(order.erpSubmission.status)) {
        throw AppError.conflict('ERP submission must be reconciled before cancellation');
      }
      await this.transitionOrThrow(
        orderId,
        OrderStatus.PENDING,
        { status: OrderStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
        tx,
      );

      await this.ordersRepository.updateOrderPayments(
        orderId,
        PaymentStatus.PENDING,
        { status: PaymentStatus.CANCELLED },
        tx,
      );

      await this.loyaltyService.reverseOrder(order, actorId, tx);
      await this.couponsService.releaseForOrder(orderId, tx);

      await this.ordersRepository.createStatusHistory(
        {
          id: generateUuidV7(),
          orderId,
          fromStatus: OrderStatus.PENDING,
          toStatus: OrderStatus.CANCELLED,
          note: reason,
          changedBy: actorId,
        },
        tx,
      );
    });

    return this.respondAndNotify(orderId, OrderStatus.CANCELLED);
  }

  /**
   * Cart, address and pricing shared by order preview and creation, in integer cents:
   * subtotal (products after product discounts) − coupon discount + delivery fee (after a
   * free-delivery coupon) − loyalty discount = total.
   */
  private async prepareCheckout(userId: string, input: CreateOrderInput, orderId: string) {
    const cart = await this.ordersRepository.getCartForCheckout(userId);

    if (!cart || cart.items.length === 0) {
      throw AppError.badRequest('Cart is empty');
    }

    this.assertCartItemsOrderable(cart.items);
    this.assertExpectedCoupon(cart.coupon?.code ?? null, input.couponCode);

    const pickup = input.fulfillmentType === FulfillmentType.PICKUP;
    if (!pickup && !input.addressId) throw AppError.badRequest('Address ID is required for delivery');
    const address = pickup ? null : await this.ordersRepository.getAddressById(input.addressId!);
    if (!pickup) {
      if (!address || address.userId !== userId) throw AppError.notFound('Address not found');
      this.assertAddressDeliverable(address);
    }

    const lines = cart.items.map((item) => this.toOrderItemData(orderId, item));
    const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    // Delivery is currently free for every address; a free-delivery coupon has nothing to waive.
    const baseDeliveryFeeCents = 0;

    const coupon: CheckoutCouponQuote | null = cart.couponId
      ? await this.couponsService.quoteForCheckout({
          couponId: cart.couponId,
          userId,
          subtotalCents,
          deliveryFeeCents: baseDeliveryFeeCents,
        })
      : null;
    const discountCents = coupon?.discountCents ?? 0;
    const deliveryFeeCents = baseDeliveryFeeCents - (coupon?.deliveryDiscountCents ?? 0);

    const payableCents = subtotalCents - discountCents + deliveryFeeCents;
    const loyalty = await this.loyaltyService.quoteCheckout(userId, {
      payableCents,
      eligibleCents: subtotalCents - discountCents,
      requestedPoints: input.loyaltyPoints ?? 0,
    });
    const totalCents = payableCents - loyalty.discountCents;

    return {
      cart,
      address,
      lines,
      subtotalCents,
      baseDeliveryFeeCents,
      deliveryFeeCents,
      discountCents,
      coupon,
      loyalty,
      totalCents,
    };
  }

  /** A checkout page that showed a different coupon (or none) must be refreshed before ordering. */
  private assertExpectedCoupon(cartCode: string | null, expected: string | null | undefined): void {
    if (expected === undefined || expected === cartCode) return;
    throw AppError.conflict('Your coupon changed. Please review your checkout before placing the order.', {
      reason: 'COUPON_CHANGED',
      couponCode: cartCode,
    });
  }

  private assertCartItemsOrderable(items: CheckoutCartItem[]): void {
    const problems: UnavailableCartItem[] = [];

    for (const item of items) {
      const { variant } = item;
      const { product } = variant;
      const orderable =
        variant.isActive &&
        product.deletedAt === null &&
        product.status === ProductStatus.ACTIVE &&
        Number(variant.price) > 0;

      if (!orderable) {
        problems.push({ cartItemId: item.id, sku: variant.sku, reason: 'UNAVAILABLE' });
        continue;
      }

      const available = variant.inventory?.quantityOnHand ?? 0;
      if (item.quantity > available) {
        problems.push({
          cartItemId: item.id,
          sku: variant.sku,
          reason: 'INSUFFICIENT_STOCK',
          available,
          requested: item.quantity,
        });
      }
    }

    if (problems.length > 0) {
      throw AppError.conflict('Some items in your cart are unavailable', { items: problems });
    }
  }

  private assertAddressDeliverable(address: CheckoutAddress): void {
    const { area } = address;
    if (!area.isActive || !area.isDeliverable || !area.city.isActive) {
      throw AppError.badRequest('Selected address is not available for delivery');
    }
  }

  private toOrderItemData(
    orderId: string,
    item: CheckoutCartItem,
  ): Prisma.OrderItemCreateManyInput & { lineTotalCents: number } {
    const { variant } = item;
    const { product } = variant;
    const pricing = resolveVariantPricing(variant);
    const unitPriceCents = toCents(pricing.price);
    const lineTotalCents = unitPriceCents * item.quantity;

    return {
      id: generateUuidV7(),
      orderId,
      productId: product.id,
      variantId: variant.id,
      productName: product.name,
      brandName: product.brand.name,
      sku: variant.sku,
      sizeLabel:
        variant.sizeValue !== null && variant.sizeUnit !== null
          ? `${Number(variant.sizeValue)} ${variant.sizeUnit}`
          : null,
      keyIngredient: product.keyIngredient,
      imageUrl: product.images[0]?.url ?? null,
      unitPrice: fromCents(unitPriceCents),
      originalUnitPrice: pricing.compareAtPrice,
      quantity: item.quantity,
      lineTotal: fromCents(lineTotalCents),
      lineTotalCents,
    };
  }

  private async deductStockForItem(
    orderNumber: string,
    orderId: string,
    adminId: string,
    item: OrderDetail['items'][number],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!item.variantId) {
      throw AppError.conflict(`Product variant for SKU ${item.sku} no longer exists`);
    }

    try {
      await this.inventoryService.applyStockMovement(
        {
          variantId: item.variantId,
          type: InventoryMovementType.SALE,
          quantity: item.quantity,
          performedBy: adminId,
          orderId,
          note: `Order ${orderNumber} confirmed`,
        },
        tx,
      );
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409 && error.details !== undefined) {
        throw AppError.conflict(`Insufficient stock for SKU ${item.sku}`, {
          sku: item.sku,
          ...(error.details as Record<string, unknown>),
        });
      }
      if (error instanceof AppError && (error.statusCode === 400 || error.statusCode === 404)) {
        throw AppError.conflict(`Product variant for SKU ${item.sku} is no longer available`);
      }
      throw error;
    }
  }

  private async transitionOrThrow(
    orderId: string,
    fromStatus: OrderStatus,
    data: Prisma.OrderUncheckedUpdateManyInput,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const affected = await this.ordersRepository.updateOrderStatus(orderId, fromStatus, data, tx);
    if (affected === 0) {
      throw AppError.conflict('Order status was changed by another operation, please retry');
    }
  }

  private async getOrderOrFail(orderId: string): Promise<OrderDetail> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order) {
      throw AppError.internal('Order could not be loaded');
    }
    return order;
  }

  /** Called only after the transaction committed; the notification cannot affect the order. */
  private async respondAndNotify(orderId: string, status: OrderStatus): Promise<OrderDetailResponse> {
    const order = await this.getOrderOrFail(orderId);
    await this.notifyOrderStatus(order, status);
    return this.toOrderDetailResponse(order);
  }

  private async notifyOrderStatus(order: OrderDetail, status: OrderStatus): Promise<void> {
    if (!this.notifications) return;
    try {
      const notification = buildOrderStatusNotification(order, status);
      if (notification) await this.notifications.notifySafely(notification);
    } catch (error) {
      logger.error(`Failed to notify order ${order.id} status ${status}`, error);
    }
  }

  private toPaginatedResponse(
    items: OrderSummary[],
    total: number,
    query: { page: number; limit: number },
  ): PaginatedOrdersResponse {
    return {
      items: items.map((order) => this.toOrderSummaryResponse(order)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  private toOrderSummaryResponse(order: OrderSummary): OrderSummaryResponse {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      totalAmount: Number(order.totalAmount),
      currency: order.currency,
      itemCount: order._count.items,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentMethod: order.payments[0]?.method ?? null,
      paymentStatus: order.payments[0]?.status ?? null,
      placedAt: order.placedAt,
      itemPreviews: order.items.map((item) => ({ productName: item.productName, imageUrl: item.imageUrl })),
    };
  }

  private toOrderDetailResponse(order: OrderDetail): OrderDetailResponse {
    const payment = order.payments[0];

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      pickup: order.pickup ? { branchId: order.pickup.branchId, branchName: order.pickup.branchName,
        branchAddress: order.pickup.branchAddress, pickupCode: order.pickup.pickupCode,
        estimatedReadyAt: order.pickup.estimatedReadyAt, readyAt: order.pickup.readyAt, pickedUpAt: order.pickup.pickedUpAt } : null,
      erpStatus: order.erpSubmission ? { status: order.erpSubmission.status, attempts: order.erpSubmission.attempts,
        lastError: order.erpSubmission.lastError, acceptedAt: order.erpSubmission.acceptedAt } : null,
      shipment: order.shipment ? { id: order.shipment.id, provider: order.shipment.provider,
        externalId: order.shipment.externalId, barcode: order.shipment.barcode, invoice: order.shipment.invoice,
        trackingUrl: order.shipment.trackingUrl, providerStatus: order.shipment.providerStatus,
        operationStatus: order.shipment.operationStatus, cost: order.shipment.cost === null ? null : Number(order.shipment.cost),
        cod: order.shipment.cod === null ? null : Number(order.shipment.cod),
        quote: order.shipment.quoteStatus ? { status: order.shipment.quoteStatus, usable: isQuoteUsable(order.shipment, order.id),
          quotedAt: order.shipment.quotedAt, expiresAt: quoteExpiresAt(order.shipment.quotedAt), currency: order.shipment.quoteCurrency,
          lastError: order.shipment.lastError, configuration: order.shipment.configuration } : null } : null,
      returnRequest: order.returnRequest ? { id: order.returnRequest.id, status: order.returnRequest.status,
        reason: order.returnRequest.reason, reviewNote: order.returnRequest.reviewNote, createdAt: order.returnRequest.createdAt } : null,
      canRequestReturn: order.status === OrderStatus.DELIVERED && !order.returnRequest && order.shipment?.operationStatus === 'SUCCEEDED' &&
        !!(order.shipment.externalId || order.shipment.barcode || order.shipment.invoice),
      currency: order.currency,
      subtotalAmount: Number(order.subtotalAmount),
      discountAmount: Number(order.discountAmount),
      deliveryFee: Number(order.deliveryFee),
      coupon: order.couponCode
        ? {
            code: order.couponCode,
            discountAmount: Number(order.couponRedemption?.discountAmount ?? order.discountAmount),
          }
        : null,
      loyaltyPointsRedeemed: order.loyaltyPointsRedeemed,
      loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount),
      loyaltyPointsEarned: order.loyaltyTransactions.reduce((sum, entry) => sum + entry.pointsDelta, 0),
      totalAmount: Number(order.totalAmount),
      customer: {
        name: order.customerName,
        phone: order.customerPhone,
        email: order.user?.email ?? null,
      },
      notes: order.notes,
      deliveryAddress: order.delivery
        ? {
            recipientName: order.delivery.recipientName,
            recipientPhone: order.delivery.recipientPhone,
            cityName: order.delivery.cityName,
            areaName: order.delivery.areaName,
            street: order.delivery.street,
            building: order.delivery.building,
            floor: order.delivery.floor,
            apartment: order.delivery.apartment,
            landmark: order.delivery.landmark,
          }
        : null,
      payment: payment
        ? {
            method: payment.method,
            status: payment.status,
            amount: Number(payment.amount),
            paidAt: payment.paidAt,
          }
        : null,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        productName: item.productName,
        brandName: item.brandName,
        sku: item.sku,
        sizeLabel: item.sizeLabel,
        imageUrl: item.imageUrl,
        unitPrice: Number(item.unitPrice),
        quantity: item.quantity,
        lineTotal: Number(item.lineTotal),
        review: item.productReview
          ? { rating: item.productReview.rating, comment: item.productReview.comment, createdAt: item.productReview.createdAt }
          : null,
      })),
      statusHistory: order.statusHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        note: entry.note,
        createdAt: entry.createdAt,
      })),
      placedAt: order.placedAt,
      completedAt: order.completedAt,
      cancelledAt: order.cancelledAt,
      cancelReason: order.cancelReason,
      canCancel: order.status === OrderStatus.PENDING,
      canReview: REVIEWABLE_ORDER_STATUSES.includes(order.status) && !order.orderReview,
      review: order.orderReview
        ? { rating: order.orderReview.rating, comment: order.orderReview.comment, createdAt: order.orderReview.createdAt }
        : null,
    };
  }
}

/** Per-product ratings must cover exactly the products of the order. */
function assertEveryProductRated(
  items: ReadonlyArray<{ productId: string }>,
  orderItemByProduct: ReadonlyMap<string, string>,
): void {
  const issues = items.flatMap((item, index) =>
    orderItemByProduct.has(item.productId)
      ? []
      : [{ location: 'body', path: `items.${index}.productId`, message: 'This product is not part of the order' }],
  );
  const rated = new Set(items.map((item) => item.productId));
  const missing = [...orderItemByProduct.keys()].filter((productId) => !rated.has(productId));
  if (missing.length > 0) {
    issues.push({ location: 'body', path: 'items', message: 'Rate every product in this order' });
  }
  if (issues.length > 0) {
    throw AppError.validation(issues, 'Request validation failed');
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}

function isAdmin(actor: OrderActor): boolean {
  return actor.role === UserRole.ADMIN || actor.role === UserRole.SUPER_ADMIN;
}

/** Human-friendly unique reference, e.g. ORE-20260928-9F3A1C7B. */
function generateOrderNumber(now: Date = new Date()): string {
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `ORE-${datePart}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

/** Money is computed in integer cents to avoid floating point drift. */
function toCents(amount: { toString(): string } | number): number {
  return Math.round(Number(amount.toString()) * 100);
}

function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}
