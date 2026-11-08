import type { Prisma } from '../../generated/prisma/client.js';
import type { BannerPlacement } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

const bannerSelect = {
  id: true,
  subheading: true,
  heading: true,
  description: true,
  imageUrl: true,
  highlights: true,
  ctaLabel: true,
  ctaUrl: true,
  secondaryCtaLabel: true,
  secondaryCtaUrl: true,
  placement: true,
  sortOrder: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BannerSelect;

export type BannerRecord = Prisma.BannerGetPayload<{ select: typeof bannerSelect }>;

export type BannerWriteData = Omit<Prisma.BannerUncheckedCreateInput, 'id'>;

const ORDER_BY: Prisma.BannerOrderByWithRelationInput[] = [{ sortOrder: 'asc' }, { createdAt: 'asc' }];

export class BannersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async list(placement: BannerPlacement): Promise<BannerRecord[]> {
    return this.prisma.banner.findMany({ where: { placement }, orderBy: ORDER_BY, select: bannerSelect });
  }

  /** Active banners whose schedule includes `now`. */
  async listLive(placement: BannerPlacement, now: Date, take: number): Promise<BannerRecord[]> {
    return this.prisma.banner.findMany({
      where: {
        placement,
        isActive: true,
        AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
      },
      orderBy: ORDER_BY,
      take,
      select: bannerSelect,
    });
  }

  async findById(id: string): Promise<BannerRecord | null> {
    return this.prisma.banner.findUnique({ where: { id }, select: bannerSelect });
  }

  async findIds(ids: string[]): Promise<Array<{ id: string; placement: BannerPlacement }>> {
    return this.prisma.banner.findMany({ where: { id: { in: ids } }, select: { id: true, placement: true } });
  }

  async nextSortOrder(placement: BannerPlacement): Promise<number> {
    const result = await this.prisma.banner.aggregate({ where: { placement }, _max: { sortOrder: true } });
    return result._max.sortOrder === null ? 0 : result._max.sortOrder + 1;
  }

  async create(id: string, data: BannerWriteData): Promise<BannerRecord> {
    return this.prisma.banner.create({ data: { ...data, id }, select: bannerSelect });
  }

  async update(id: string, data: Prisma.BannerUncheckedUpdateInput): Promise<BannerRecord> {
    return this.prisma.banner.update({ where: { id }, data, select: bannerSelect });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.banner.delete({ where: { id }, select: { id: true } });
  }

  /** Gives each banner its position in `ids` as its sort order. */
  async reorder(ids: string[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      for (const [index, id] of ids.entries()) {
        await tx.banner.update({ where: { id }, data: { sortOrder: index }, select: { id: true } });
      }
    });
  }
}
