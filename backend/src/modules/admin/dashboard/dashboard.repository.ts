import type { Prisma } from '../../../generated/prisma/client.js';
import { OrderStatus, UserRole } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';

/** Orders whose revenue is realised. */
export const COMPLETED_ORDER_STATUSES = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

const lowStockVariantSelect = {
  id: true,
  sku: true,
  product: { select: { id: true, name: true } },
  inventory: { select: { quantityOnHand: true, lowStockThreshold: true } },
} satisfies Prisma.ProductVariantSelect;

export type LowStockVariantRecord = Prisma.ProductVariantGetPayload<{ select: typeof lowStockVariantSelect }>;

export class DashboardRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async countCustomers(): Promise<number> {
    return this.prisma.user.count({ where: { role: UserRole.CUSTOMER, deletedAt: null } });
  }

  async countOrdersByStatus(): Promise<Array<{ status: OrderStatus; count: number }>> {
    const groups = await this.prisma.order.groupBy({ by: ['status'], _count: { _all: true } });
    return groups.map((g) => ({ status: g.status, count: g._count._all }));
  }

  async sumCompletedRevenue(): Promise<number> {
    const result = await this.prisma.order.aggregate({
      where: { status: { in: COMPLETED_ORDER_STATUSES } },
      _sum: { totalAmount: true },
    });
    return Number(result._sum.totalAmount ?? 0);
  }

  /**
   * Active variants of non-deleted products whose stock is at or below their
   * threshold (variants without an inventory record have no stock).
   */
  async getLowStockVariants(take: number): Promise<{ items: LowStockVariantRecord[]; total: number }> {
    const where: Prisma.ProductVariantWhereInput = {
      isActive: true,
      product: { deletedAt: null },
      OR: [
        { inventory: null },
        { inventory: { quantityOnHand: { lte: this.prisma.inventory.fields.lowStockThreshold } } },
      ],
    };

    const [items, total] = await Promise.all([
      this.prisma.productVariant.findMany({
        where,
        orderBy: [{ inventory: { quantityOnHand: 'asc' } }, { sku: 'asc' }],
        take,
        select: lowStockVariantSelect,
      }),
      this.prisma.productVariant.count({ where }),
    ]);

    return { items, total };
  }
}
