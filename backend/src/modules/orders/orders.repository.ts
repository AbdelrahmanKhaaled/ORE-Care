import type { Prisma } from '../../generated/prisma/client.js';
import { LoyaltyTransactionType, type OrderStatus, type PaymentStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type OrdersDbClient = PrismaClient | Prisma.TransactionClient;

/** Lines returned with each order summary for thumbnails. */
export const ORDER_ITEM_PREVIEWS = 3;

const checkoutCartSelect = {
  id: true,
  couponId: true,
  coupon: { select: { code: true } },
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      quantity: true,
      product: {
        select: {
          id: true,
          name: true,
          sku: true,
          erpExternalId: true,
          sizeValue: true,
          sizeUnit: true,
          regularPrice: true,
          salePrice: true,
          compareAtPrice: true,
          status: true,
          deletedAt: true,
          keyIngredient: true,
          inventory: { select: { erpAvailable: true, reservedQuantity: true } },
          brand: { select: { name: true } },
          images: {
            select: { url: true },
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            take: 1,
          },
        },
      },
    },
  },
} satisfies Prisma.CartSelect;

export type CheckoutCart = Prisma.CartGetPayload<{ select: typeof checkoutCartSelect }>;
export type CheckoutCartItem = CheckoutCart['items'][number];

const checkoutAddressSelect = {
  id: true,
  userId: true,
  recipientName: true,
  recipientPhone: true,
  street: true,
  building: true,
  floor: true,
  apartment: true,
  landmark: true,
  shortAddress: true,
  latitude: true,
  longitude: true,
  area: {
    select: {
      name: true,
      isActive: true,
      isDeliverable: true,
      city: { select: { name: true, isActive: true } },
    },
  },
} satisfies Prisma.AddressSelect;

export type CheckoutAddress = Prisma.AddressGetPayload<{ select: typeof checkoutAddressSelect }>;

export const orderDetailSelect = {
  id: true,
  orderNumber: true,
  userId: true,
  status: true,
  fulfillmentType: true,
  currency: true,
  subtotalAmount: true,
  discountAmount: true,
  deliveryFee: true,
  codFee: true,
  couponCode: true,
  couponRedemption: { select: { discountAmount: true } },
  loyaltyPointsRedeemed: true,
  loyaltyDiscountAmount: true,
  totalAmount: true,
  customerName: true,
  customerPhone: true,
  user: { select: { email: true } },
  loyaltyTransactions: {
    where: { type: LoyaltyTransactionType.EARN },
    select: { pointsDelta: true },
  },
  notes: true,
  placedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  cancelReasonCode: true,
  receivedAt: true,
  receiptConfirmedAt: true,
  autoCompleteDueAt: true,
  finalizedAt: true,
  completionSource: true,
  deliveryEventRef: true,
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      productId: true,
      product: { select: { erpExternalId: true } },
      productName: true,
      brandName: true,
      sku: true,
      sizeLabel: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
      productReview: { select: { rating: true, comment: true, createdAt: true } },
    },
  },
  delivery: {
    select: {
      dispatchedAt: true,
      deliveredAt: true,
      recipientName: true,
      recipientPhone: true,
      cityName: true,
      areaName: true,
      street: true,
      building: true,
      floor: true,
      apartment: true,
      landmark: true,
      shortAddress: true,
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { method: true, status: true, amount: true, paidAt: true },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, fromStatus: true, toStatus: true, note: true, internalNote: true, eventType: true, source: true, actorType: true,
      reasonCode: true, providerEventId: true, correlationId: true, relatedRequestId: true, customerVisible: true, metadata: true,
      changedBy: true, createdAt: true,
    },
  },
  orderReview: { select: { rating: true, comment: true, createdAt: true } },
  /** The live branch row supplies the address when the stored snapshot is empty or outdated (no data is invented). */
  pickup: { include: { branch: { select: { id: true, name: true, addressLine: true, district: true, city: true, phone: true } } } },
  erpSubmission: true,
  shipment: true,
  returnRequest: true,
  refundRequests: { select: { status: true, requestType: true, items: { select: { orderItemId: true, quantity: true } } } },
} satisfies Prisma.OrderSelect;

export type OrderDetail = Prisma.OrderGetPayload<{ select: typeof orderDetailSelect }>;

const orderSummarySelect = {
  fulfillmentType: true,
  id: true,
  orderNumber: true,
  status: true,
  totalAmount: true,
  currency: true,
  placedAt: true,
  customerName: true,
  customerPhone: true,
  payments: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { method: true, status: true },
  },
  _count: { select: { items: true } },
  items: {
    orderBy: { id: 'asc' },
    take: ORDER_ITEM_PREVIEWS,
    select: { productName: true, imageUrl: true },
  },
} satisfies Prisma.OrderSelect;

export type OrderSummary = Prisma.OrderGetPayload<{ select: typeof orderSummarySelect }>;

export interface OrderListFilters {
  fulfillmentType?: 'DELIVERY' | 'PICKUP';
  userId?: string;
  status?: OrderStatus;
  /** Any of these statuses (ignored when `status` is set). */
  statuses?: OrderStatus[];
  /** Matches order number, customer name or customer phone. */
  search?: string;
  placedFrom?: Date;
  placedTo?: Date;
  skip: number;
  take: number;
}

export class OrdersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Runs the callback inside one interactive Prisma transaction.
   */
  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  // ---------------------------------------------------------------------------
  // Checkout sources
  // ---------------------------------------------------------------------------

  /**
   * Loads the user's cart with everything needed to validate and snapshot order items.
   */
  async getCartForCheckout(userId: string): Promise<CheckoutCart | null> {
    return this.prisma.cart.findUnique({
      where: { userId },
      select: checkoutCartSelect,
    });
  }

  /**
   * Loads an address with its area and city for delivery validation and snapshotting.
   */
  async getAddressById(addressId: string): Promise<CheckoutAddress | null> {
    return this.prisma.address.findUnique({
      where: { id: addressId },
      select: checkoutAddressSelect,
    });
  }

  /**
   * Loads the customer's contact details stored on the order.
   */
  async getUserContact(userId: string): Promise<{ fullName: string; phoneE164: string } | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true, phoneE164: true },
    });
  }

  /**
   * Removes the given lines from a cart (only the lines that were ordered).
   */
  async deleteCartItems(cartId: string, itemIds: string[], db: OrdersDbClient = this.prisma): Promise<number> {
    const result = await db.cartItem.deleteMany({
      where: { cartId, id: { in: itemIds } },
    });
    return result.count;
  }

  // ---------------------------------------------------------------------------
  // Orders
  // ---------------------------------------------------------------------------

  /** The idempotency record of (user, scope, key), if one was committed. */
  async findIdempotencyRecord(
    userId: string,
    scope: string,
    key: string,
    db: OrdersDbClient = this.prisma,
  ): Promise<{ requestHash: string; resourceId: string } | null> {
    return db.idempotencyRecord.findUnique({
      where: { userId_scope_key: { userId, scope, key } },
      select: { requestHash: true, resourceId: true },
    });
  }

  /** Throws a unique-constraint error (P2002) when (user, scope, key) is already claimed. */
  async createIdempotencyRecord(data: Prisma.IdempotencyRecordUncheckedCreateInput, db: OrdersDbClient = this.prisma): Promise<void> {
    await db.idempotencyRecord.create({ data, select: { id: true } });
  }

  async createOrder(data: Prisma.OrderUncheckedCreateInput, db: OrdersDbClient = this.prisma): Promise<{ id: string }> {
    return db.order.create({ data, select: { id: true } });
  }

  async createOrderItems(
    data: Prisma.OrderItemCreateManyInput[],
    db: OrdersDbClient = this.prisma,
  ): Promise<number> {
    const result = await db.orderItem.createMany({ data });
    return result.count;
  }

  async createOrderDelivery(
    data: Prisma.OrderDeliveryUncheckedCreateInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<void> {
    await db.orderDelivery.create({ data, select: { orderId: true } });
  }

  async createPaymentRecord(
    data: Prisma.PaymentUncheckedCreateInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<void> {
    await db.payment.create({ data, select: { id: true } });
  }

  async createStatusHistory(
    data: Prisma.OrderStatusHistoryUncheckedCreateInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<void> {
    await db.orderStatusHistory.create({ data, select: { id: true } });
  }

  /** History row guarded by its logical-event key: false when that event was already recorded (webhook retry, duplicate job). */
  async createStatusHistoryOnce(data: Prisma.OrderStatusHistoryUncheckedCreateInput & { dedupeKey: string }, db: OrdersDbClient = this.prisma): Promise<boolean> {
    const existing = await db.orderStatusHistory.findFirst({ where: { dedupeKey: data.dedupeKey }, select: { id: true } });
    if (existing) return false;
    await db.orderStatusHistory.create({ data, select: { id: true } });
    return true;
  }

  /** Row lock (InnoDB FOR UPDATE) so lifecycle steps of one order serialize with every other order writer. */
  async lockOrder(orderId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  }

  /** Shipment row lock (if any): serializes completion decisions with carrier exception writes. */
  async lockShipment(orderId: string, db: Prisma.TransactionClient): Promise<void> {
    await db.$queryRaw`SELECT id FROM shipments WHERE order_id = ${orderId} FOR UPDATE`;
  }

  /** Conditional lifecycle update (status + extra guards): returns the affected rows (0 = another writer got there first). */
  async updateOrderWhere(where: Prisma.OrderWhereInput & { id: string }, data: Prisma.OrderUncheckedUpdateManyInput, db: OrdersDbClient = this.prisma): Promise<number> {
    return (await db.order.updateMany({ where, data })).count;
  }

  /** Open after-sales requests: a dispute that suspends the automatic completion. */
  async countOpenAfterSales(orderId: string, db: OrdersDbClient = this.prisma): Promise<number> {
    return db.refundRequest.count({ where: { orderId, status: { in: ['REQUESTED', 'APPROVED', 'PROCESSING', 'FAILED', 'UNKNOWN'] } } });
  }

  /** Operational data merged into the administrator timeline. */
  async getOperationalRecords(orderId: string) {
    const [shipmentEvents, webhooks, jobs] = await Promise.all([
      this.prisma.shipmentEvent.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' }, take: 200 }),
      this.prisma.logestechsWebhookEvent.findMany({ where: { orderId }, orderBy: { receivedAt: 'asc' }, take: 200,
        select: { id: true, status: true, rawStatus: true, attempts: true, error: true, receivedAt: true, processedAt: true } }),
      this.prisma.backgroundJob.findMany({ where: { dedupeKey: { contains: orderId } }, orderBy: { createdAt: 'asc' }, take: 200,
        select: { id: true, type: true, status: true, attempts: true, maxAttempts: true, lastError: true, runAt: true, createdAt: true, completedAt: true, result: true } }),
    ]);
    return { shipmentEvents, webhooks, jobs };
  }

  async getOrderById(id: string, db: OrdersDbClient = this.prisma): Promise<OrderDetail | null> {
    return db.order.findUnique({
      where: { id },
      select: orderDetailSelect,
    });
  }

  async getOrdersByUserId(
    userId: string,
    options: { skip: number; take: number; statuses?: OrderStatus[] },
  ): Promise<{ items: OrderSummary[]; total: number }> {
    return this.getAllOrders({ userId, ...options });
  }

  async getAllOrders(filters: OrderListFilters): Promise<{ items: OrderSummary[]; total: number }> {
    const where: Prisma.OrderWhereInput = {
      ...(filters.fulfillmentType && { fulfillmentType: filters.fulfillmentType }),
      ...(filters.userId !== undefined && { userId: filters.userId }),
      ...(filters.status !== undefined
        ? { status: filters.status }
        : filters.statuses !== undefined && { status: { in: filters.statuses } }),
      ...(filters.search !== undefined && {
        OR: [
          { orderNumber: { contains: filters.search } },
          { customerName: { contains: filters.search } },
          { customerPhone: { contains: filters.search } },
        ],
      }),
      ...((filters.placedFrom !== undefined || filters.placedTo !== undefined) && {
        placedAt: {
          ...(filters.placedFrom !== undefined && { gte: filters.placedFrom }),
          ...(filters.placedTo !== undefined && { lte: filters.placedTo }),
        },
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: orderSummarySelect,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { items, total };
  }

  async getBranch(id: string) {
    return this.prisma.branch.findFirst({ where: { id, isActive: true, deletedAt: null } });
  }

  async recordLocalConfirmationFailure(orderId: string): Promise<boolean> {
    const result = await this.prisma.erpOrderSubmission.updateMany({ where: { orderId, status: 'SUCCEEDED' }, data: {
      lastError: 'ERP accepted the order, but local confirmation failed. Retry the same order; ERP will not be resubmitted.',
    } });
    return result.count > 0;
  }

  /** Stores INBUCO's order.confirmed data on the order's ERP submission (created if the row is missing). */
  async recordErpConfirmation(orderId: string, data: { confirmedAt: Date; invoice: Prisma.InputJsonValue | null; branchId?: string | null }, db: OrdersDbClient): Promise<void> {
    const fields = { erpConfirmedAt: data.confirmedAt, ...(data.invoice !== null && { erpInvoice: data.invoice }),
      ...(data.branchId ? { erpApprovalBranchId: data.branchId.slice(0, 191) } : {}) };
    await db.erpOrderSubmission.upsert({ where: { orderId }, create: { orderId, status: 'SUCCEEDED', ...fields }, update: fields });
  }

  /** Stores INBUCO's order.cancelled data on the order's ERP submission (created if the row is missing). */
  async recordErpCancellation(orderId: string, data: { cancelledAt: Date; reason: string | null }, db: OrdersDbClient): Promise<void> {
    const fields = { erpCancelledAt: data.cancelledAt, erpCancelReason: data.reason };
    await db.erpOrderSubmission.upsert({ where: { orderId }, create: { orderId, ...fields }, update: fields });
  }

  async clearErpError(orderId: string, db: OrdersDbClient): Promise<void> {
    await db.erpOrderSubmission.updateMany({ where: { orderId, status: 'SUCCEEDED' }, data: { lastError: null } });
  }

  async listBranches() {
    return this.prisma.branch.findMany({ where: { isActive: true, deletedAt: null },
      select: { id: true, name: true, addressLine: true, phone: true }, orderBy: { name: 'asc' } });
  }

  async savePickup(data: Prisma.OrderPickupUncheckedCreateInput, db: OrdersDbClient) {
    return db.orderPickup.upsert({ where: { orderId: data.orderId }, create: data,
      update: { branchId: data.branchId, branchName: data.branchName, branchAddress: data.branchAddress,
        estimatedReadyAt: data.estimatedReadyAt } });
  }

  async updatePickup(orderId: string, data: Prisma.OrderPickupUncheckedUpdateManyInput, db: OrdersDbClient) {
    return db.orderPickup.updateMany({ where: { orderId }, data });
  }

  /**
   * Moves an order to a new status only if it is still in `fromStatus`
   * (guards against concurrent transitions). Returns the number of affected rows.
   */
  async updateOrderStatus(
    id: string,
    fromStatus: OrderStatus,
    data: Prisma.OrderUncheckedUpdateManyInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<number> {
    const result = await db.order.updateMany({
      where: { id, status: fromStatus },
      data,
    });
    return result.count;
  }

  /**
   * Updates the order's payments that are currently in `fromStatus`.
   */
  async updateOrderPayments(
    orderId: string,
    fromStatus: PaymentStatus,
    data: Prisma.PaymentUncheckedUpdateManyInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<number> {
    const result = await db.payment.updateMany({
      where: { orderId, status: fromStatus },
      data,
    });
    return result.count;
  }

  async createOrderReview(
    data: Prisma.OrderReviewUncheckedCreateInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<void> {
    await db.orderReview.create({ data, select: { id: true } });
  }

  async updateOrderDelivery(
    orderId: string,
    data: Prisma.OrderDeliveryUncheckedUpdateManyInput,
    db: OrdersDbClient = this.prisma,
  ): Promise<void> {
    await db.orderDelivery.updateMany({
      where: { orderId },
      data,
    });
  }
}
