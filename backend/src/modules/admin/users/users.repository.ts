import type { Prisma } from '../../../generated/prisma/client.js';
import { ReviewStatus, type UserRole, type UserStatus } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';
import { COMPLETED_ORDER_STATUSES } from '../dashboard/dashboard.repository.js';

/** Never select credentials (passwordHash) or tokens here. */
const userSummarySelect = {
  id: true,
  fullName: true,
  phoneE164: true,
  email: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  _count: { select: { orders: true } },
} satisfies Prisma.UserSelect;

const userDetailSelect = {
  ...userSummarySelect,
  phoneVerifiedAt: true,
  deletedAt: true,
  profile: { select: { avatarUrl: true, gender: true, dateOfBirth: true } },
  skinProfile: { select: { id: true } },
  _count: { select: { orders: true, addresses: true } },
} satisfies Prisma.UserSelect;

const skinProfileSummarySelect = {
  updatedAt: true,
  currentResponse: {
    select: {
      ageRange: true,
      productPreference: true,
      submittedAt: true,
      skinType: { select: { name: true } },
      concerns: { select: { skinConcern: { select: { name: true } } } },
      goals: { select: { beautyGoal: { select: { name: true } } } },
    },
  },
  latestSession: { select: { status: true, headlineGoal: true, completedAt: true } },
} satisfies Prisma.SkinProfileSelect;

export type AdminUserSummaryRecord = Prisma.UserGetPayload<{ select: typeof userSummarySelect }>;
export type AdminUserDetailRecord = Prisma.UserGetPayload<{ select: typeof userDetailSelect }>;
export type AdminSkinProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof skinProfileSummarySelect }>;

export interface UserReviewStats {
  productReviews: number;
  hiddenProductReviews: number;
  averageProductRating: number | null;
  orderReviews: number;
  averageOrderRating: number | null;
}

export interface UserListFilters {
  skip: number;
  take: number;
  search?: string;
  status?: UserStatus;
  /** `STAFF` matches ADMIN and SUPER_ADMIN. */
  role: UserRole | 'STAFF';
}

export class AdminUsersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listUsers(filters: UserListFilters): Promise<{ items: AdminUserSummaryRecord[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: filters.role === 'STAFF' ? { in: ['ADMIN', 'SUPER_ADMIN'] } : filters.role,
      ...(filters.status !== undefined && { status: filters.status }),
      ...(filters.search !== undefined && {
        OR: [
          { fullName: { contains: filters.search } },
          { phoneE164: { contains: filters.search } },
          { email: { contains: filters.search } },
        ],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: userSummarySelect,
      }),
      this.prisma.user.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<AdminUserDetailRecord | null> {
    return this.prisma.user.findUnique({ where: { id }, select: userDetailSelect });
  }

  async getCompletedOrderStats(userId: string): Promise<{ count: number; totalSpent: number }> {
    const result = await this.prisma.order.aggregate({
      where: { userId, status: { in: COMPLETED_ORDER_STATUSES } },
      _count: { _all: true },
      _sum: { totalAmount: true },
    });
    return { count: result._count._all, totalSpent: Number(result._sum.totalAmount ?? 0) };
  }

  async findSkinProfileSummary(userId: string): Promise<AdminSkinProfileRecord | null> {
    return this.prisma.skinProfile.findUnique({ where: { userId }, select: skinProfileSummarySelect });
  }

  async getReviewStats(userId: string): Promise<UserReviewStats> {
    const [productReviews, hiddenProductReviews, orderReviews] = await Promise.all([
      this.prisma.productReview.aggregate({ where: { userId }, _count: { _all: true }, _avg: { rating: true } }),
      this.prisma.productReview.count({ where: { userId, status: ReviewStatus.HIDDEN } }),
      this.prisma.orderReview.aggregate({ where: { userId }, _count: { _all: true }, _avg: { rating: true } }),
    ]);
    return {
      productReviews: productReviews._count._all,
      hiddenProductReviews,
      averageProductRating: productReviews._avg.rating,
      orderReviews: orderReviews._count._all,
      averageOrderRating: orderReviews._avg.rating,
    };
  }

  /** Updates the status; suspending also revokes every active refresh token. */
  async updateStatus(id: string, status: UserStatus, revokeSessions: boolean): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status }, select: { id: true } });
      if (revokeSessions) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });
  }
}
