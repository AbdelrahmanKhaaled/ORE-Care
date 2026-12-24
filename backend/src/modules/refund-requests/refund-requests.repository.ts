import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { RefundRequestStatus } from '../../generated/prisma/enums.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const refundRequestInclude = {
  order: { select: { id: true, orderNumber: true, userId: true, customerName: true, customerPhone: true, status: true, fulfillmentType: true, currency: true, totalAmount: true } },
  items: { select: { id: true, orderItemId: true, quantity: true, unitPrice: true, amount: true,
    orderItem: { select: { productName: true, brandName: true, sku: true, sizeLabel: true, imageUrl: true } } } },
  history: { orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, note: true, changedBy: true, createdAt: true } },
} satisfies Prisma.RefundRequestInclude;
export type RefundRequestDetail = Prisma.RefundRequestGetPayload<{ include: typeof refundRequestInclude }>;

/** What a refund decision needs to know about an order, read after the order row was locked. */
export const refundOrderInclude = {
  items: { orderBy: { id: 'asc' } },
  payments: { orderBy: { createdAt: 'desc' }, take: 1 },
  returnRequest: { select: { status: true } },
  refundRequests: { select: { id: true, status: true, requestedAmount: true, approvedAmount: true, items: { select: { orderItemId: true, quantity: true } } } },
} satisfies Prisma.OrderInclude;
export type RefundOrder = Prisma.OrderGetPayload<{ include: typeof refundOrderInclude }>;

export class RefundRequestsRepository {
  constructor(private readonly db: PrismaClient) {}

  runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(callback);
  }

  /** Row lock: refund requests of one order (create, approve, record result) serialize here, so quantities and amounts cannot be double-claimed. */
  async lockOrder(orderId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  }

  getOrder(orderId: string, db: Db = this.db) {
    return db.order.findUnique({ where: { id: orderId }, include: refundOrderInclude });
  }

  create(data: Prisma.RefundRequestUncheckedCreateInput, db: Db) { return db.refundRequest.create({ data, select: { id: true } }); }
  createItems(data: Prisma.RefundRequestItemUncheckedCreateInput[], db: Db) { return db.refundRequestItem.createMany({ data }); }
  createHistory(data: Prisma.RefundRequestHistoryUncheckedCreateInput, db: Db) { return db.refundRequestHistory.create({ data, select: { id: true } }); }

  get(id: string, db: Db = this.db) { return db.refundRequest.findUnique({ where: { id }, include: refundRequestInclude }); }
  /** Row including the (encrypted) payout destination: ONLY for the reveal operation. */
  getRaw(id: string, db: Db = this.db) { return db.refundRequest.findUnique({ where: { id }, select: { id: true, status: true, payoutMethod: true, payoutMask: true, payoutDestination: true } }); }
  listForOrder(orderId: string, db: Db = this.db) {
    return db.refundRequest.findMany({ where: { orderId }, include: refundRequestInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
  }
  async list(query: { page: number; limit: number; status?: RefundRequestStatus; orderId?: string }) {
    const where: Prisma.RefundRequestWhereInput = { ...(query.status && { status: query.status }), ...(query.orderId && { orderId: query.orderId }) };
    const [items, total] = await Promise.all([
      this.db.refundRequest.findMany({ where, include: refundRequestInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.db.refundRequest.count({ where }),
    ]);
    return { items, total };
  }

  /** Conditional transition: true only for the call whose update changed the row (exactly one concurrent caller does). */
  async transition(id: string, from: RefundRequestStatus[], data: Prisma.RefundRequestUncheckedUpdateManyInput, db: Db = this.db): Promise<boolean> {
    const result = await db.refundRequest.updateMany({ where: { id, status: { in: from } }, data });
    return result.count === 1;
  }

  /** Whole-order payment moves PAID -> REFUNDED only once the money of the full paid amount has been paid back. */
  async markPaymentRefunded(paymentId: string, db: Db): Promise<void> {
    await db.payment.updateMany({ where: { id: paymentId, status: 'PAID' }, data: { status: 'REFUNDED' } });
  }

  findIdempotencyRecord(userId: string, scope: string, key: string, db: Db = this.db) {
    return db.idempotencyRecord.findUnique({ where: { userId_scope_key: { userId, scope, key } }, select: { requestHash: true, resourceId: true } });
  }
  createIdempotencyRecord(data: Prisma.IdempotencyRecordUncheckedCreateInput, db: Db) {
    return db.idempotencyRecord.create({ data, select: { id: true } });
  }
}
