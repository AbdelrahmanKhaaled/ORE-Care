import type { Prisma } from '../../../generated/prisma/client.js';
import { OrderStatus, ProductStatus, UserRole } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';
import { findProductIdsBySellable } from '../inventory/inventory.repository.js';

/** Orders whose revenue is realised. */
export const COMPLETED_ORDER_STATUSES = [OrderStatus.DELIVERED, OrderStatus.PICKED_UP];

const lowStockProductSelect = {
  id: true,
  name: true,
  sku: true,
  inventory: { select: { erpAvailable: true, reservedQuantity: true, lowStockThreshold: true } },
} satisfies Prisma.ProductSelect;

export type LowStockProductRecord = Prisma.ProductGetPayload<{ select: typeof lowStockProductSelect }>;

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
   * Active, non-deleted products whose sellable stock (ERP availability minus reservations) is at or
   * below their threshold. Products without an inventory record have no stock.
   */
  async getLowStockProducts(take: number): Promise<{ items: LowStockProductRecord[]; total: number }> {
    const ids = await findProductIdsBySellable(this.prisma, 'lowOrOut');
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      deletedAt: null,
      OR: [{ inventory: null }, { id: { in: ids } }],
    };

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ inventory: { erpAvailable: 'asc' } }, { name: 'asc' }],
        take,
        select: lowStockProductSelect,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total };
  }
}
