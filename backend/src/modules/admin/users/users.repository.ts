import type { Prisma } from '../../../generated/prisma/client.js';
import type { UserRole, UserStatus } from '../../../generated/prisma/enums.js';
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

export type AdminUserSummaryRecord = Prisma.UserGetPayload<{ select: typeof userSummarySelect }>;
export type AdminUserDetailRecord = Prisma.UserGetPayload<{ select: typeof userDetailSelect }>;

export interface UserListFilters {
  skip: number;
  take: number;
  search?: string;
  status?: UserStatus;
  role: UserRole;
}

export class AdminUsersRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listUsers(filters: UserListFilters): Promise<{ items: AdminUserSummaryRecord[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: filters.role,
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
