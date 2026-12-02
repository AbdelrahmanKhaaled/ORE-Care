import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';
import type { InventoryStockFilter } from '../admin.validation.js';

export const inventoryItemSelect = {
  id: true,
  name: true,
  sku: true,
  barcode: true,
  status: true,
  images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
  inventory: {
    select: { erpAvailable: true, reservedQuantity: true, lowStockThreshold: true, erpSyncedAt: true },
  },
  branchStock: {
    select: { branchId: true, erpAvailable: true, branch: { select: { name: true } } },
    orderBy: [{ branch: { name: 'asc' } }],
  },
} satisfies Prisma.ProductSelect;

export type AdminInventoryRecord = Prisma.ProductGetPayload<{ select: typeof inventoryItemSelect }>;

export type SellableCondition = 'low' | 'out' | 'lowOrOut';

/**
 * Ids of products whose sellable stock (erp_available - reserved_quantity) matches the condition.
 * Prisma cannot compare an arithmetic expression with another column, so this is a raw read.
 * Products without an inventory row are not returned: callers add `inventory: null` themselves.
 */
export async function findProductIdsBySellable(
  prisma: Pick<PrismaClient, '$queryRaw'>,
  condition: SellableCondition,
): Promise<string[]> {
  const rows =
    condition === 'out'
      ? await prisma.$queryRaw<Array<{ product_id: string }>>`
          SELECT product_id FROM inventory WHERE erp_available - reserved_quantity <= 0`
      : condition === 'low'
        ? await prisma.$queryRaw<Array<{ product_id: string }>>`
            SELECT product_id FROM inventory
            WHERE erp_available - reserved_quantity > 0 AND erp_available - reserved_quantity <= low_stock_threshold`
        : await prisma.$queryRaw<Array<{ product_id: string }>>`
            SELECT product_id FROM inventory WHERE erp_available - reserved_quantity <= low_stock_threshold`;
  return rows.map((row) => row.product_id);
}

export interface InventoryListFilters {
  skip: number;
  take: number;
  search?: string;
  lowStock?: boolean;
  stockStatus?: InventoryStockFilter;
}

export class AdminInventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listProducts(filters: InventoryListFilters): Promise<{ items: AdminInventoryRecord[]; total: number }> {
    const and: Prisma.ProductWhereInput[] = [{ deletedAt: null }];

    if (filters.search !== undefined) {
      and.push({
        OR: [
          { name: { contains: filters.search } },
          { nameAr: { contains: filters.search } },
          { nameEn: { contains: filters.search } },
          { sku: { contains: filters.search } },
          { barcode: { contains: filters.search } },
        ],
      });
    }

    if (filters.lowStock === true) {
      const ids = await findProductIdsBySellable(this.prisma, 'lowOrOut');
      and.push({ status: 'ACTIVE', OR: [{ inventory: null }, { id: { in: ids } }] });
    }

    if (filters.stockStatus === 'low') {
      and.push({ id: { in: await findProductIdsBySellable(this.prisma, 'low') } });
    } else if (filters.stockStatus === 'out') {
      and.push({ OR: [{ inventory: null }, { id: { in: await findProductIdsBySellable(this.prisma, 'out') } }] });
    }

    const where: Prisma.ProductWhereInput = { AND: and };

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ inventory: { erpAvailable: 'asc' } }, { name: 'asc' }],
        skip: filters.skip,
        take: filters.take,
        select: inventoryItemSelect,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total };
  }

  async findProduct(productId: string): Promise<AdminInventoryRecord | null> {
    return this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: inventoryItemSelect,
    });
  }

  async findPerformers(userIds: string[]): Promise<Array<{ id: string; fullName: string }>> {
    if (userIds.length === 0) return [];
    return this.prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true },
    });
  }
}
