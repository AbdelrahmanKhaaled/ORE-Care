import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

const inventoryItemSelect = {
  id: true,
  sku: true,
  sizeValue: true,
  sizeUnit: true,
  price: true,
  isActive: true,
  product: { select: { id: true, name: true, status: true } },
  inventory: { select: { quantityOnHand: true, lowStockThreshold: true, updatedAt: true } },
} satisfies Prisma.ProductVariantSelect;

export type AdminInventoryRecord = Prisma.ProductVariantGetPayload<{ select: typeof inventoryItemSelect }>;

export interface InventoryListFilters {
  skip: number;
  take: number;
  search?: string;
  lowStock?: boolean;
}

export class AdminInventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listVariants(filters: InventoryListFilters): Promise<{ items: AdminInventoryRecord[]; total: number }> {
    const and: Prisma.ProductVariantWhereInput[] = [{ product: { deletedAt: null } }];

    if (filters.search !== undefined) {
      and.push({
        OR: [{ sku: { contains: filters.search } }, { product: { name: { contains: filters.search } } }],
      });
    }

    if (filters.lowStock === true) {
      and.push({
        isActive: true,
        OR: [
          { inventory: null },
          { inventory: { quantityOnHand: { lte: this.prisma.inventory.fields.lowStockThreshold } } },
        ],
      });
    }

    const where: Prisma.ProductVariantWhereInput = { AND: and };

    const [items, total] = await Promise.all([
      this.prisma.productVariant.findMany({
        where,
        orderBy: [{ inventory: { quantityOnHand: 'asc' } }, { sku: 'asc' }],
        skip: filters.skip,
        take: filters.take,
        select: inventoryItemSelect,
      }),
      this.prisma.productVariant.count({ where }),
    ]);

    return { items, total };
  }
}
