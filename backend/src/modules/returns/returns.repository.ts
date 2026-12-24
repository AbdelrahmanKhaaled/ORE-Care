import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { RefundStatus, ReturnRequestStatus } from '../../generated/prisma/enums.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const returnInclude = {
  order: { select: { id: true, orderNumber: true, userId: true, customerName: true, customerPhone: true,
    status: true, currency: true, totalAmount: true, completedAt: true, items: { select: { id: true, productName: true, quantity: true, unitPrice: true } } } },
  shipment: true,
  history: { orderBy: { createdAt: 'asc' }, select: { fromStatus: true, toStatus: true, note: true, changedBy: true, createdAt: true } },
  refund: true,
} satisfies Prisma.ReturnRequestInclude;
export type ReturnDetail = Prisma.ReturnRequestGetPayload<{ include: typeof returnInclude }>;

export const refundInclude = {
  order: { select: { id: true, orderNumber: true, userId: true, customerName: true } },
  returnRequest: { select: { id: true, status: true, reasonCode: true, resolution: true } },
} satisfies Prisma.RefundInclude;
export type RefundDetail = Prisma.RefundGetPayload<{ include: typeof refundInclude }>;

export class ReturnsRepository {
  constructor(private readonly db: PrismaClient) {}

  runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.db.$transaction(callback);
  }

  // --- orders -------------------------------------------------------------------------------------------------
  getOrder(orderId: string, db: Db = this.db) {
    return db.order.findUnique({
      where: { id: orderId },
      include: { shipment: true, returnRequest: true, payments: { orderBy: { createdAt: 'desc' }, take: 1 },
        refundRequests: { where: { status: { not: 'REJECTED' } }, select: { id: true } } },
    });
  }

  // --- returns ------------------------------------------------------------------------------------------------
  createReturn(data: Prisma.ReturnRequestUncheckedCreateInput, db: Db) {
    return db.returnRequest.create({ data, select: { id: true } });
  }
  createHistory(
    data: { returnRequestId: string; fromStatus: ReturnRequestStatus | null; toStatus: ReturnRequestStatus; note?: string | null; changedBy: string | null; id: string },
    db: Db,
  ) {
    return db.returnStatusHistory.create({ data: { note: null, ...data }, select: { id: true } });
  }
  get(id: string, db: Db = this.db) { return db.returnRequest.findUnique({ where: { id }, include: returnInclude }); }
  getByOrder(orderId: string, db: Db = this.db) { return db.returnRequest.findUnique({ where: { orderId }, include: returnInclude }); }

  async list(query: { page: number; limit: number; status?: ReturnRequestStatus }) {
    const where: Prisma.ReturnRequestWhereInput = query.status ? { status: query.status } : {};
    const [items, total] = await Promise.all([
      this.db.returnRequest.findMany({ where, include: returnInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.db.returnRequest.count({ where }),
    ]);
    return { items, total };
  }

  /** Conditional transition: returns whether this call changed the row (exactly one concurrent caller does). */
  async transition(id: string, from: ReturnRequestStatus[], data: Prisma.ReturnRequestUncheckedUpdateManyInput, db: Db = this.db): Promise<boolean> {
    const result = await db.returnRequest.updateMany({ where: { id, status: { in: from } }, data });
    return result.count === 1;
  }
  claimShipment(id: string) {
    return this.db.returnRequest.updateMany({ where: { id, status: 'APPROVED', operationStatus: 'PENDING' }, data: { operationStatus: 'PROCESSING', lastError: null } });
  }
  updateReturn(id: string, data: Prisma.ReturnRequestUncheckedUpdateInput, db: Db = this.db) {
    return db.returnRequest.update({ where: { id }, data, select: { id: true } });
  }

  // --- refunds ------------------------------------------------------------------------------------------------
  /** Throws a unique-constraint error (P2002) when the order or the return already has a refund. */
  createRefund(data: Prisma.RefundUncheckedCreateInput, db: Db) {
    return db.refund.create({ data, select: { id: true } });
  }
  getRefund(id: string, db: Db = this.db) { return db.refund.findUnique({ where: { id }, include: refundInclude }); }
  getRefundRaw(id: string, db: Db = this.db) { return db.refund.findUnique({ where: { id }, select: { id: true, status: true, payoutMethod: true, payoutMask: true, payoutDestination: true } }); }
  getRefundByOrder(orderId: string, db: Db = this.db) { return db.refund.findUnique({ where: { orderId }, include: refundInclude }); }
  async listRefunds(query: { page: number; limit: number; status?: RefundStatus }) {
    const where: Prisma.RefundWhereInput = query.status ? { status: query.status } : {};
    const [items, total] = await Promise.all([
      this.db.refund.findMany({ where, include: refundInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.db.refund.count({ where }),
    ]);
    return { items, total };
  }
  async transitionRefund(id: string, from: RefundStatus[], data: Prisma.RefundUncheckedUpdateManyInput, db: Db = this.db): Promise<boolean> {
    const result = await db.refund.updateMany({ where: { id, status: { in: from } }, data });
    return result.count === 1;
  }
  /** The order's payment moves PAID -> REFUNDED once the money has been paid back. */
  async markPaymentRefunded(paymentId: string, db: Db): Promise<void> {
    await db.payment.updateMany({ where: { id: paymentId, status: 'PAID' }, data: { status: 'REFUNDED' } });
  }

  // --- idempotency --------------------------------------------------------------------------------------------
  findIdempotencyRecord(userId: string, scope: string, key: string, db: Db = this.db) {
    return db.idempotencyRecord.findUnique({ where: { userId_scope_key: { userId, scope, key } }, select: { requestHash: true, resourceId: true } });
  }
  createIdempotencyRecord(data: Prisma.IdempotencyRecordUncheckedCreateInput, db: Db) {
    return db.idempotencyRecord.create({ data, select: { id: true } });
  }
}
