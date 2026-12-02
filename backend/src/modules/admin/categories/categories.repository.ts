import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

const categorySelect = {
  id: true,
  erpExternalId: true,
  erpCode: true,
  erpUpdatedAt: true,
  parentId: true,
  name: true,
  nameAr: true,
  nameEn: true,
  slug: true,
  description: true,
  imageUrl: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  parent: { select: { id: true, name: true } },
  _count: {
    select: {
      productCategories: { where: { product: { deletedAt: null } } },
      children: { where: { deletedAt: null } },
    },
  },
} satisfies Prisma.CategorySelect;

export type AdminCategoryRecord = Prisma.CategoryGetPayload<{ select: typeof categorySelect }>;

export interface CategoryListFilters {
  skip: number;
  take: number;
  search?: string;
  parentId?: string;
  isActive?: boolean;
}

/** Categories are owned by INBUCO and written only by the synchronisation; the admin only reads them. */
export class AdminCategoriesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listCategories(filters: CategoryListFilters): Promise<{ items: AdminCategoryRecord[]; total: number }> {
    const where: Prisma.CategoryWhereInput = {
      deletedAt: null,
      ...(filters.parentId !== undefined && { parentId: filters.parentId }),
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search !== undefined && {
        OR: [
          { name: { contains: filters.search } },
          { nameAr: { contains: filters.search } },
          { nameEn: { contains: filters.search } },
          { slug: { contains: filters.search } },
        ],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.category.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        skip: filters.skip,
        take: filters.take,
        select: categorySelect,
      }),
      this.prisma.category.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<AdminCategoryRecord | null> {
    return this.prisma.category.findUnique({ where: { id }, select: categorySelect });
  }
}
