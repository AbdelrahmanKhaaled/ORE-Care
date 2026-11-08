import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';

export const returnInclude = {
  order: { select: { id: true, orderNumber: true, userId: true, customerName: true, customerPhone: true,
    status: true, currency: true, totalAmount: true, items: { select: { id: true, productName: true, quantity: true, unitPrice: true } } } },
  shipment: true,
} satisfies Prisma.ReturnRequestInclude;
export type ReturnDetail = Prisma.ReturnRequestGetPayload<{ include: typeof returnInclude }>;

export class ReturnsRepository {
  constructor(private readonly db: PrismaClient) {}
  getOrder(orderId: string) {
    return this.db.order.findUnique({ where: { id: orderId }, include: { shipment: true, returnRequest: true } });
  }
  create(data: Prisma.ReturnRequestUncheckedCreateInput) {
    return this.db.returnRequest.create({ data, include: returnInclude });
  }
  get(id: string) { return this.db.returnRequest.findUnique({ where: { id }, include: returnInclude }); }
  async list(page: number, limit: number) {
    const [items, total] = await Promise.all([
      this.db.returnRequest.findMany({ include: returnInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * limit, take: limit }),
      this.db.returnRequest.count(),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }
  review(id: string, status: 'APPROVED' | 'REJECTED', actorId: string, reviewNote?: string) {
    return this.db.returnRequest.updateMany({ where: { id, status: 'PENDING' },
      data: { status, reviewedBy: actorId, reviewedAt: new Date(), reviewNote: reviewNote ?? null } });
  }
  claim(id: string) {
    return this.db.returnRequest.updateMany({ where: { id, status: 'APPROVED', operationStatus: 'PENDING' },
      data: { operationStatus: 'PROCESSING', lastError: null } });
  }
  update(id: string, data: Prisma.ReturnRequestUncheckedUpdateInput) {
    return this.db.returnRequest.update({ where: { id }, data, include: returnInclude });
  }
  advance(id: string, from: 'RETURN_IN_PROGRESS' | 'RETURNED', to: 'RETURNED' | 'COMPLETED') {
    return this.db.returnRequest.updateMany({ where: { id, status: from }, data: { status: to } });
  }
}
