import type { OrderStatus } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';

export class AdminOrdersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async countByStatus(fulfillmentType?: 'DELIVERY' | 'PICKUP'): Promise<Array<{ status: OrderStatus; count: number }>> {
    const groups = await this.prisma.order.groupBy({ by: ['status'], where: { fulfillmentType }, _count: { _all: true } });
    return groups.map((g) => ({ status: g.status, count: g._count._all }));
  }

  async findStatus(id: string): Promise<OrderStatus | null> {
    const order = await this.prisma.order.findUnique({ where: { id }, select: { status: true } });
    return order?.status ?? null;
  }
}
