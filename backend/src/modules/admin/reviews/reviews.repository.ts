import type { Prisma } from '../../../generated/prisma/client.js';
import type { ReviewStatus } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';

/** Reviewer contact details (email, phone) are intentionally not selected. */
const adminReviewSelect = {
  id: true,
  rating: true,
  comment: true,
  status: true,
  orderItemId: true,
  createdAt: true,
  updatedAt: true,
  product: {
    select: {
      id: true,
      name: true,
      slug: true,
      images: { select: { url: true }, orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }], take: 1 },
    },
  },
  user: { select: { id: true, fullName: true } },
} satisfies Prisma.ProductReviewSelect;

export type AdminReviewRecord = Prisma.ProductReviewGetPayload<{ select: typeof adminReviewSelect }>;

export interface ReviewListFilters {
  skip: number;
  take: number;
  search?: string;
  status?: ReviewStatus;
  productId?: string;
  rating?: number;
}

export class AdminReviewsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listReviews(filters: ReviewListFilters): Promise<{ items: AdminReviewRecord[]; total: number }> {
    const where: Prisma.ProductReviewWhereInput = {
      ...(filters.status !== undefined && { status: filters.status }),
      ...(filters.productId !== undefined && { productId: filters.productId }),
      ...(filters.rating !== undefined && { rating: filters.rating }),
      ...(filters.search !== undefined && {
        OR: [
          { user: { fullName: { contains: filters.search } } },
          { product: { name: { contains: filters.search } } },
          { comment: { contains: filters.search } },
        ],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.productReview.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: adminReviewSelect,
      }),
      this.prisma.productReview.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<AdminReviewRecord | null> {
    return this.prisma.productReview.findUnique({ where: { id }, select: adminReviewSelect });
  }
}
