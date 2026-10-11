import type { Prisma } from '../../generated/prisma/client.js';
import { OrderStatus, type ProductStatus, ReviewStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { ReviewSort } from './reviews.types.js';

export type ReviewsDbClient = PrismaClient | Prisma.TransactionClient;

const reviewSelect = {
  id: true,
  productId: true,
  userId: true,
  rating: true,
  comment: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProductReviewSelect;

const publicReviewSelect = {
  rating: true,
  comment: true,
  orderItemId: true,
  createdAt: true,
  updatedAt: true,
  user: { select: { fullName: true } },
} satisfies Prisma.ProductReviewSelect;

const ownReviewSelect = {
  ...reviewSelect,
  product: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ProductReviewSelect;

export type ReviewRecord = Prisma.ProductReviewGetPayload<{ select: typeof reviewSelect }>;
export type PublicReviewRecord = Prisma.ProductReviewGetPayload<{ select: typeof publicReviewSelect }>;
export type OwnReviewRecord = Prisma.ProductReviewGetPayload<{ select: typeof ownReviewSelect }>;

const REVIEW_ORDER: Record<ReviewSort, Prisma.ProductReviewOrderByWithRelationInput[]> = {
  newest: [{ createdAt: 'desc' }, { id: 'desc' }],
  highest: [{ rating: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  lowest: [{ rating: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
};

export class ReviewsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  // ---------------------------------------------------------------------------
  // Reviews
  // ---------------------------------------------------------------------------

  async createReview(
    data: {
      id: string;
      productId: string;
      userId: string;
      orderItemId: string;
      rating: number;
      comment: string | null;
    },
    db: ReviewsDbClient = this.prisma,
  ): Promise<void> {
    await db.productReview.create({ data, select: { id: true } });
  }

  async getReviewById(id: string, db: ReviewsDbClient = this.prisma): Promise<ReviewRecord | null> {
    return db.productReview.findUnique({ where: { id }, select: reviewSelect });
  }

  async getOwnReviewById(id: string): Promise<OwnReviewRecord | null> {
    return this.prisma.productReview.findUnique({ where: { id }, select: ownReviewSelect });
  }

  /** Published reviews of a product. */
  async getProductReviews(
    productId: string,
    options: { skip: number; take: number; sort: ReviewSort },
  ): Promise<{ items: PublicReviewRecord[]; total: number }> {
    const where: Prisma.ProductReviewWhereInput = { productId, status: ReviewStatus.PUBLISHED };

    const [items, total] = await Promise.all([
      this.prisma.productReview.findMany({
        where,
        orderBy: REVIEW_ORDER[options.sort],
        skip: options.skip,
        take: options.take,
        select: publicReviewSelect,
      }),
      this.prisma.productReview.count({ where }),
    ]);

    return { items, total };
  }

  async getUserReviews(
    userId: string,
    pagination: { skip: number; take: number },
  ): Promise<{ items: OwnReviewRecord[]; total: number }> {
    const where: Prisma.ProductReviewWhereInput = { userId };

    const [items, total] = await Promise.all([
      this.prisma.productReview.findMany({
        where,
        orderBy: REVIEW_ORDER.newest,
        skip: pagination.skip,
        take: pagination.take,
        select: ownReviewSelect,
      }),
      this.prisma.productReview.count({ where }),
    ]);

    return { items, total };
  }

  async updateReview(
    id: string,
    data: { rating?: number; comment?: string | null },
    db: ReviewsDbClient = this.prisma,
  ): Promise<void> {
    await db.productReview.update({ where: { id }, data, select: { id: true } });
  }

  async updateReviewStatus(id: string, status: ReviewStatus, db: ReviewsDbClient = this.prisma): Promise<void> {
    await db.productReview.update({ where: { id }, data: { status }, select: { id: true } });
  }

  async deleteReview(id: string, db: ReviewsDbClient = this.prisma): Promise<void> {
    await db.productReview.delete({ where: { id }, select: { id: true } });
  }

  /** Removes the user's review of a product, if any (one review per user and product). */
  async deleteUserProductReview(userId: string, productId: string, db: ReviewsDbClient = this.prisma): Promise<void> {
    await db.productReview.deleteMany({ where: { userId, productId } });
  }

  // ---------------------------------------------------------------------------
  // Validation queries
  // ---------------------------------------------------------------------------

  async findProductById(
    productId: string,
  ): Promise<{ id: string; status: ProductStatus; deletedAt: Date | null } | null> {
    return this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, status: true, deletedAt: true },
    });
  }

  /**
   * Most recent order item for this product in one of the user's DELIVERED orders.
   */
  async checkDeliveredPurchase(userId: string, productId: string): Promise<{ id: string } | null> {
    return this.prisma.orderItem.findFirst({
      where: { productId, order: { userId, status: OrderStatus.DELIVERED } },
      orderBy: [{ order: { completedAt: 'desc' } }, { id: 'desc' }],
      select: { id: true },
    });
  }

  async getExistingUserReview(userId: string, productId: string): Promise<{ id: string } | null> {
    return this.prisma.productReview.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { id: true },
    });
  }

  // ---------------------------------------------------------------------------
  // Rating summary
  // ---------------------------------------------------------------------------

  /** Count of published reviews per rating value. */
  async getProductRatingSummary(
    productId: string,
    db: ReviewsDbClient = this.prisma,
  ): Promise<Array<{ rating: number; count: number }>> {
    const groups = await db.productReview.groupBy({
      by: ['rating'],
      where: { productId, status: ReviewStatus.PUBLISHED },
      _count: { _all: true },
    });
    return groups.map((group) => ({ rating: group.rating, count: group._count._all }));
  }

  async updateProductRatingStats(
    productId: string,
    stats: { ratingAvg: number; ratingCount: number },
    db: ReviewsDbClient = this.prisma,
  ): Promise<void> {
    await db.product.update({ where: { id: productId }, data: stats, select: { id: true } });
  }
}
