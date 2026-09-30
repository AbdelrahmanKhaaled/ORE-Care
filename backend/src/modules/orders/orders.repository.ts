import type { Prisma } from '../../generated/prisma/client.js';
import type { OrderStatus, PaymentStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type OrdersDbClient = PrismaClient | Prisma.TransactionClient;

const checkoutCartSelect = {
  id: true,
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      quantity: true,
      variant: {
        select: {
          id: true,
          sku: true,
          sizeValue: true,
          sizeUnit: true,
          price: true,
          compareAtPrice: true,
          isActive: true,
          inventory: { select: { quantityOnHand: true } },
          product: {
            select: {
              id: true,
              name: true,
              status: true,
              deletedAt: true,
              keyIngredient: true,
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

const orderDetailSelect = {
  id: true,
  orderNumber: true,
  userId: true,
  status: true,
  fulfillmentType: true,
  currency: true,
  subtotalAmount: true,
  discountAmount: true,
  deliveryFee: true,
  totalAmount: true,
  customerName: true,
  customerPhone: true,
  user: { select: { email: true } },
  notes: true,
  placedAt: true,
  completedAt: true,
  cancelledAt: true,
  cancelReason: true,
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      productId: true,
      variantId: true,
      productName: true,
      brandName: true,
      sku: true,
      sizeLabel: true,
      imageUrl: true,
      unitPrice: true,
      quantity: true,
      lineTotal: true,
    },
  },
  delivery: {
    select: {
      recipientName: true,
      recipientPhone: true,
      cityName: true,
      areaName: true,
      street: true,
      building: true,
      floor: true,
      apartment: true,
      landmark: true,
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { method: true, status: true, amount: true, paidAt: true },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    select: { fromStatus: true, toStatus: true, note: true, createdAt: true },
  },
} satisfies Prisma.OrderSelect;

export type OrderDetail = Prisma.OrderGetPayload<{ select: typeof orderDetailSelect }>;

const orderSummarySelect = {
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
} satisfies Prisma.OrderSelect;

export type OrderSummary = Prisma.OrderGetPayload<{ select: typeof orderSummarySelect }>;

export interface OrderListFilters {
  userId?: string;
  status?: OrderStatus;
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

  async getOrderById(id: string, db: OrdersDbClient = this.prisma): Promise<OrderDetail | null> {
    return db.order.findUnique({
      where: { id },
      select: orderDetailSelect,
    });
  }

  async getOrdersByUserId(
    userId: string,
    pagination: { skip: number; take: number },
  ): Promise<{ items: OrderSummary[]; total: number }> {
    return this.getAllOrders({ userId, ...pagination });
  }

  async getAllOrders(filters: OrderListFilters): Promise<{ items: OrderSummary[]; total: number }> {
    const where: Prisma.OrderWhereInput = {
      ...(filters.userId !== undefined && { userId: filters.userId }),
      ...(filters.status !== undefined && { status: filters.status }),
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
