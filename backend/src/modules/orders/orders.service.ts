import { randomBytes } from 'node:crypto';

import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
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
import type { InventoryService } from '../inventory/inventory.service.js';
import type {
  CheckoutAddress,
  CheckoutCartItem,
  OrderDetail,
  OrdersRepository,
  OrderSummary,
} from './orders.repository.js';
import type {
  CreateOrderInput,
  OrderDetailResponse,
  OrderSummaryResponse,
  PaginatedOrdersResponse,
  UpdateOrderStatusInput,
} from './orders.types.js';
import type { AdminOrderListQueryInput, OrderListQueryInput } from './orders.validation.js';

export const ORDER_CURRENCY = 'EGP';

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

export class OrdersService {
  constructor(
    private readonly ordersRepository: OrdersRepository,
    private readonly inventoryService: InventoryService,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  /**
   * Creates a PENDING cash-on-delivery order from the user's cart.
   * Stock is validated but NOT deducted; deduction happens on admin confirmation.
   */
  async createOrder(userId: string, input: CreateOrderInput): Promise<OrderDetailResponse> {
    const cart = await this.ordersRepository.getCartForCheckout(userId);

    if (!cart || cart.items.length === 0) {
      throw AppError.badRequest('Cart is empty');
    }

    this.assertCartItemsOrderable(cart.items);

    const address = await this.ordersRepository.getAddressById(input.addressId);
    if (!address || address.userId !== userId) {
      throw AppError.notFound('Address not found');
    }
    this.assertAddressDeliverable(address);

    const contact = await this.ordersRepository.getUserContact(userId);
    if (!contact) {
      throw AppError.unauthorized('User not found');
    }

    const orderId = generateUuidV7();
    const lines = cart.items.map((item) => this.toOrderItemData(orderId, item));
    const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
    const deliveryFeeCents = 0;
    const discountCents = 0;
    const totalCents = subtotalCents + deliveryFeeCents - discountCents;

    await this.ordersRepository.runInTransaction(async (tx) => {
      await this.ordersRepository.createOrder(
        {
          id: orderId,
          orderNumber: generateOrderNumber(),
          userId,
          status: OrderStatus.PENDING,
          fulfillmentType: FulfillmentType.DELIVERY,
          currency: ORDER_CURRENCY,
          subtotalAmount: fromCents(subtotalCents),
          discountAmount: fromCents(discountCents),
          deliveryFee: fromCents(deliveryFeeCents),
          totalAmount: fromCents(totalCents),
          customerName: contact.fullName,
          customerPhone: contact.phoneE164,
          notes: input.notes ?? null,
        },
        tx,
      );

      await this.ordersRepository.createOrderItems(
        lines.map(({ lineTotalCents: _lineTotalCents, ...data }) => data),
        tx,
      );

      await this.ordersRepository.createOrderDelivery(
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

      await this.ordersRepository.deleteCartItems(
        cart.id,
        cart.items.map((item) => item.id),
        tx,
      );
    });

    return this.getOrderResponseOrFail(orderId);
  }

  async getMyOrders(userId: string, query: OrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getOrdersByUserId(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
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

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async getAllOrders(query: AdminOrderListQueryInput): Promise<PaginatedOrdersResponse> {
    const { items, total } = await this.ordersRepository.getAllOrders({
      status: query.status,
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
  async confirmOrder(adminId: string, orderId: string): Promise<OrderDetailResponse> {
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

    return this.getOrderResponseOrFail(orderId);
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
  ): Promise<OrderDetailResponse> {
    await this.ordersRepository.runInTransaction(async (tx) => {
      const order = await this.ordersRepository.getOrderById(orderId, tx);

      if (!order) {
        throw AppError.notFound('Order not found');
      }

      if (ADMIN_STATUS_TRANSITIONS[order.status] !== input.status) {
        const hint =
          order.status === OrderStatus.PENDING && input.status === OrderStatus.CONFIRMED
            ? ' Use PATCH /orders/:id/confirm to confirm an order.'
            : '';
        throw AppError.conflict(`Invalid status transition from ${order.status} to ${input.status}.${hint}`, {
          currentStatus: order.status,
          allowedNextStatus: ADMIN_STATUS_TRANSITIONS[order.status] ?? null,
        });
      }

      const now = new Date();
      const isDelivered = input.status === OrderStatus.DELIVERED;

      await this.transitionOrThrow(
        orderId,
        order.status,
        { status: input.status, ...(isDelivered && { completedAt: now }) },
        tx,
      );

      if (input.status === OrderStatus.OUT_FOR_DELIVERY) {
        await this.ordersRepository.updateOrderDelivery(orderId, { dispatchedAt: now }, tx);
      }

      if (isDelivered) {
        await this.ordersRepository.updateOrderDelivery(orderId, { deliveredAt: now }, tx);
        await this.ordersRepository.updateOrderPayments(
          orderId,
          PaymentStatus.PENDING,
          { status: PaymentStatus.PAID, paidAt: now, collectedBy: adminId },
          tx,
        );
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

    return this.getOrderResponseOrFail(orderId);
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * PENDING -> CANCELLED. No inventory movement is created because stock is only
   * deducted on confirmation. `ownerId` restricts the order to one customer.
   */
  private async cancelPendingOrder(
    orderId: string,
    actorId: string,
    reason: string,
    ownerId?: string,
  ): Promise<OrderDetailResponse> {
    await this.ordersRepository.runInTransaction(async (tx) => {
      const order = await this.ordersRepository.getOrderById(orderId, tx);

      if (!order || (ownerId !== undefined && order.userId !== ownerId)) {
        throw AppError.notFound('Order not found');
      }

      if (order.status !== OrderStatus.PENDING) {
        throw AppError.conflict(`Only PENDING orders can be cancelled (current status: ${order.status})`);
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

    return this.getOrderResponseOrFail(orderId);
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
    const unitPriceCents = toCents(variant.price);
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
      originalUnitPrice: variant.compareAtPrice,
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

  private async getOrderResponseOrFail(orderId: string): Promise<OrderDetailResponse> {
    const order = await this.ordersRepository.getOrderById(orderId);
    if (!order) {
      throw AppError.internal('Order could not be loaded');
    }
    return this.toOrderDetailResponse(order);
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
      totalAmount: Number(order.totalAmount),
      currency: order.currency,
      itemCount: order._count.items,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      paymentMethod: order.payments[0]?.method ?? null,
      paymentStatus: order.payments[0]?.status ?? null,
      placedAt: order.placedAt,
    };
  }

  private toOrderDetailResponse(order: OrderDetail): OrderDetailResponse {
    const payment = order.payments[0];

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      currency: order.currency,
      subtotalAmount: Number(order.subtotalAmount),
      discountAmount: Number(order.discountAmount),
      deliveryFee: Number(order.deliveryFee),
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
    };
  }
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
