import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

const categorySelect = {
  id: true,
  parentId: true,
  name: true,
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

export type CategoryWriteData = Omit<Prisma.CategoryUncheckedCreateInput, 'id'>;

export class AdminCategoriesRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listCategories(filters: CategoryListFilters): Promise<{ items: AdminCategoryRecord[]; total: number }> {
    const where: Prisma.CategoryWhereInput = {
      deletedAt: null,
      ...(filters.parentId !== undefined && { parentId: filters.parentId }),
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search !== undefined && {
        OR: [{ name: { contains: filters.search } }, { slug: { contains: filters.search } }],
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

  async findBySlug(slug: string): Promise<{ id: string } | null> {
    return this.prisma.category.findUnique({ where: { slug }, select: { id: true } });
  }

  async findParentId(id: string): Promise<{ parentId: string | null; deletedAt: Date | null } | null> {
    return this.prisma.category.findUnique({ where: { id }, select: { parentId: true, deletedAt: true } });
  }

  async create(id: string, data: CategoryWriteData): Promise<AdminCategoryRecord> {
    return this.prisma.category.create({ data: { ...data, id }, select: categorySelect });
  }

  async update(id: string, data: Partial<CategoryWriteData>): Promise<AdminCategoryRecord> {
    return this.prisma.category.update({ where: { id }, data, select: categorySelect });
  }

  async softDelete(id: string): Promise<void> {
    await this.prisma.category.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
      select: { id: true },
    });
  }
}
