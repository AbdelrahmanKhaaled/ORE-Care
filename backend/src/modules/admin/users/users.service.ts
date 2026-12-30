import { AppError } from '../../../common/errors/AppError.js';
import { UserRole, UserStatus } from '../../../generated/prisma/enums.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { AuditActorContext } from '../../audit/audit.types.js';
import { assessAnswers } from '../../skin-analysis/skin-assessment.js';
import { effectiveAge } from '../../skin-profile/questionnaire-answers.service.js';
import type { SkinProfileRepository } from '../../skin-profile/skin-profile.repository.js';
import type {
  AdminActor,
  AdminUserDetail,
  AdminUserSkinProfile,
  AdminUserSummary,
  Paginated,
} from '../admin.types.js';
import { toPagination, toSkipTake } from '../admin.utils.js';
import type { UserListQueryInput, UserStatusBodyInput } from '../admin.validation.js';
import type {
  AdminUserDetailRecord,
  AdminUserSummaryRecord,
  AdminUsersRepository,
  UserReviewStats,
} from './users.repository.js';

/** Roles each admin role may activate or suspend. */
const MANAGEABLE_ROLES: Record<string, readonly UserRole[]> = {
  [UserRole.ADMIN]: [UserRole.CUSTOMER],
  [UserRole.SUPER_ADMIN]: [UserRole.CUSTOMER, UserRole.ADMIN],
};

export class AdminUsersService {
  constructor(
    private readonly usersRepository: AdminUsersRepository,
    private readonly auditService: AuditService,
    private readonly skinProfiles: SkinProfileRepository,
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
    const [orderStats, reviewStats] = await Promise.all([
      this.usersRepository.getCompletedOrderStats(id),
      this.usersRepository.getReviewStats(id),
    ]);
    return toDetail(user, orderStats, reviewStats);
  }

  /**
   * A customer's skin profile, for the few admins allowed to see it. The view is recorded before the data is returned
   * and refused when it cannot be. The record names the customer only: skin answers are never copied into the audit log.
   */
  async getSkinProfile(id: string, audit: AuditActorContext): Promise<AdminUserSkinProfile> {
    const user = await this.findOrThrow(id);
    const record = user.role === UserRole.CUSTOMER ? await this.skinProfiles.getSkinProfileByUserId(id) : null;
    if (!record) throw AppError.notFound('This customer has no skin profile');
    await this.auditService.logOrThrow({
      ...audit,
      action: 'SKIN_PROFILE_VIEWED',
      module: 'SKIN_PROFILES',
      entityType: 'User',
      entityId: id,
      oldValue: null,
      newValue: null,
    });
    const answers = record.currentResponse;
    const age = effectiveAge(answers.ageRange, record.user.profile?.dateOfBirth ?? null);
    return {
      age,
      profile: assessAnswers({ ...answers, ageRange: age.range }).assessment,
      submittedAt: answers.submittedAt,
      updatedAt: record.updatedAt,
    };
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

function toDetail(
  user: AdminUserDetailRecord,
  orderStats: { count: number; totalSpent: number },
  reviewStats: UserReviewStats,
): AdminUserDetail {
  return {
    ...toSummary(user),
    phoneVerifiedAt: user.phoneVerifiedAt,
    profile: user.profile
      ? { avatarUrl: user.profile.avatarUrl, gender: user.profile.gender, dateOfBirth: user.profile.dateOfBirth }
      : null,
    addressCount: user._count.addresses,
    hasSkinProfile: user.skinProfile !== null,
    skinProfile: null,
    orderStats: { completedOrders: orderStats.count, totalSpent: orderStats.totalSpent },
    reviewStats: {
      ...reviewStats,
      averageProductRating: roundRating(reviewStats.averageProductRating),
      averageOrderRating: roundRating(reviewStats.averageOrderRating),
    },
  };
}

function roundRating(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}
