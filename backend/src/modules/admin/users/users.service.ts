import { AppError } from '../../../common/errors/AppError.js';
import { UserRole, UserStatus } from '../../../generated/prisma/enums.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import type { AdminActor, AdminUserDetail, AdminUserSummary, Paginated } from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { UserListQueryInput, UserStatusBodyInput } from '../admin.validation.js';
import type { AdminUserDetailRecord, AdminUserSummaryRecord, AdminUsersRepository } from './users.repository.js';

/** Roles each admin role may activate or suspend. */
const MANAGEABLE_ROLES: Record<string, readonly UserRole[]> = {
  [UserRole.ADMIN]: [UserRole.CUSTOMER],
  [UserRole.SUPER_ADMIN]: [UserRole.CUSTOMER, UserRole.ADMIN],
};

export class AdminUsersService {
  constructor(
    private readonly usersRepository: AdminUsersRepository,
    private readonly auditService: AuditService,
  ) {}

  async listUsers(query: UserListQueryInput): Promise<Paginated<AdminUserSummary>> {
    const { items, total } = await this.usersRepository.listUsers({
      ...toSkipTake(query),
      search: query.search,
      status: query.status,
      role: query.role,
    });
    return { items: items.map(toSummary), pagination: toPagination(query, total) };
  }

  async getUser(id: string): Promise<AdminUserDetail> {
    const user = await this.findOrThrow(id);
    const stats = await this.usersRepository.getCompletedOrderStats(id);
    return toDetail(user, stats);
  }

  async updateStatus(
    actor: AdminActor,
    id: string,
    input: UserStatusBodyInput,
    audit: AuditActorContext,
  ): Promise<AdminUserDetail> {
    if (actor.id === id) {
      throw AppError.forbidden('You cannot change your own account status');
    }

    const user = await this.findOrThrow(id);
    if (!(MANAGEABLE_ROLES[actor.role] ?? []).includes(user.role)) {
      throw AppError.forbidden('You are not allowed to change the status of this account');
    }

    if (user.status !== input.status) {
      await this.usersRepository.updateStatus(id, input.status, input.status === UserStatus.SUSPENDED);
      await this.auditService.log({
        ...audit,
        action: 'USER_STATUS_CHANGED',
        module: 'USERS',
        entityType: 'User',
        entityId: id,
        oldValue: { status: user.status },
        newValue: { status: input.status },
      });
    }

    return this.getUser(id);
  }

  private async findOrThrow(id: string): Promise<AdminUserDetailRecord> {
    const user = await this.usersRepository.findById(id);
    if (!user || user.deletedAt) {
      throw AppError.notFound('User not found');
    }
    return user;
  }
}

function toSummary(user: AdminUserSummaryRecord | AdminUserDetailRecord): AdminUserSummary {
  return {
    id: user.id,
    fullName: user.fullName,
    phoneE164: user.phoneE164,
    email: user.email,
    role: user.role,
    status: user.status,
    orderCount: user._count.orders,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function toDetail(user: AdminUserDetailRecord, stats: { count: number; totalSpent: number }): AdminUserDetail {
  return {
    ...toSummary(user),
    phoneVerifiedAt: user.phoneVerifiedAt,
    profile: user.profile
      ? { avatarUrl: user.profile.avatarUrl, gender: user.profile.gender, dateOfBirth: user.profile.dateOfBirth }
      : null,
    addressCount: user._count.addresses,
    hasSkinProfile: user.skinProfile !== null,
    orderStats: { completedOrders: stats.count, totalSpent: stats.totalSpent },
  };
}
