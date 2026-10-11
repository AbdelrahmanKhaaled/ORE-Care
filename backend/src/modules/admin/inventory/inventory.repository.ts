import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';
import type { InventoryStockFilter } from '../admin.validation.js';

const inventoryItemSelect = {
  id: true,
  sku: true,
  sizeValue: true,
  sizeUnit: true,
  price: true,
  isActive: true,
  product: {
    select: {
      id: true,
      name: true,
      status: true,
      images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
    },
  },
  inventory: { select: { quantityOnHand: true, lowStockThreshold: true, updatedAt: true } },
} satisfies Prisma.ProductVariantSelect;

export type AdminInventoryRecord = Prisma.ProductVariantGetPayload<{ select: typeof inventoryItemSelect }>;

export interface InventoryListFilters {
  skip: number;
  take: number;
  search?: string;
  lowStock?: boolean;
  stockStatus?: InventoryStockFilter;
}

export class AdminInventoryRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listVariants(filters: InventoryListFilters): Promise<{ items: AdminInventoryRecord[]; total: number }> {
    const and: Prisma.ProductVariantWhereInput[] = [{ product: { deletedAt: null } }];
    const thresholdField = this.prisma.inventory.fields.lowStockThreshold;

    if (filters.search !== undefined) {
      and.push({
        OR: [{ sku: { contains: filters.search } }, { product: { name: { contains: filters.search } } }],
      });
    }

    if (filters.lowStock === true) {
      and.push({
        isActive: true,
        OR: [{ inventory: null }, { inventory: { quantityOnHand: { lte: thresholdField } } }],
      });
    }

    if (filters.stockStatus === 'low') {
      and.push({ inventory: { quantityOnHand: { gt: 0, lte: thresholdField } } });
    } else if (filters.stockStatus === 'out') {
      and.push({ OR: [{ inventory: null }, { inventory: { quantityOnHand: { lte: 0 } } }] });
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

  async findVariant(variantId: string): Promise<AdminInventoryRecord | null> {
    return this.prisma.productVariant.findFirst({
      where: { id: variantId, product: { deletedAt: null } },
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
