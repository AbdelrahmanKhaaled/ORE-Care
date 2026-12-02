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

/** Brands are derived from INBUCO products by the synchronisation; the admin only reads them. */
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
}
