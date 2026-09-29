import type { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../database/prisma.js';

const brandSelect = {
  id: true,
  name: true,
  slug: true,
  logoUrl: true,
  bannerUrl: true,
  tagline: true,
  description: true,
  sortOrder: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
  _count: { select: { products: { where: { deletedAt: null } } } },
} satisfies Prisma.BrandSelect;

export type AdminBrandRecord = Prisma.BrandGetPayload<{ select: typeof brandSelect }>;

export interface BrandListFilters {
  skip: number;
  take: number;
  search?: string;
  isActive?: boolean;
}

export type BrandWriteData = Omit<Prisma.BrandUncheckedCreateInput, 'id'>;

export class AdminBrandsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listBrands(filters: BrandListFilters): Promise<{ items: AdminBrandRecord[]; total: number }> {
    const where: Prisma.BrandWhereInput = {
      deletedAt: null,
      ...(filters.isActive !== undefined && { isActive: filters.isActive }),
      ...(filters.search !== undefined && {
        OR: [{ name: { contains: filters.search } }, { slug: { contains: filters.search } }],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.brand.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        skip: filters.skip,
        take: filters.take,
        select: brandSelect,
      }),
      this.prisma.brand.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<AdminBrandRecord | null> {
    return this.prisma.brand.findUnique({ where: { id }, select: brandSelect });
  }

  async findBySlug(slug: string): Promise<{ id: string } | null> {
    return this.prisma.brand.findUnique({ where: { slug }, select: { id: true } });
  }

  async findByName(name: string): Promise<{ id: string } | null> {
    return this.prisma.brand.findUnique({ where: { name }, select: { id: true } });
  }

  async create(id: string, data: BrandWriteData): Promise<AdminBrandRecord> {
    return this.prisma.brand.create({ data: { ...data, id }, select: brandSelect });
  }

  async update(id: string, data: Partial<BrandWriteData>): Promise<AdminBrandRecord> {
    return this.prisma.brand.update({ where: { id }, data, select: brandSelect });
  }

  async softDelete(id: string): Promise<void> {
    await this.prisma.brand.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
      select: { id: true },
    });
  }
}
