import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { logger } from '../../common/utils/logger.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AccountDeletionStatus, UserRole } from '../../generated/prisma/enums.js';
import { toPagination, toSkipTake } from '../admin/admin.utils.js';
import type { Paginated } from '../admin/admin.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import {
  type AccountDeletionRepository,
  type BlockingOrder,
  type DeletionRequestWithUser,
  EVALUABLE_DELETION_STATUSES,
  evaluateBlockingOrders,
  OPEN_DELETION_STATUSES,
} from './account-deletion.repository.js';
import type {
  AdminDeletionRequestView,
  CustomerDeletionRequestView,
  DeletionRequestOutcome,
} from './account-deletion.types.js';
import type { DeletionRequestListQuery } from './account-deletion.validation.js';
import type { UsersRepository } from './users.repository.js';
import type { UsersService } from './users.service.js';

/** Stable `details.reason` values of the 409 responses, for clients to branch on. */
export const DeletionConflict = {
  BLOCKED: 'ACCOUNT_DELETION_BLOCKED_BY_ACTIVE_ORDERS',
  NOT_CANCELLABLE: 'ACCOUNT_DELETION_NOT_CANCELLABLE',
  INVALID_TRANSITION: 'ACCOUNT_DELETION_INVALID_TRANSITION',
} as const;

/** Thrown inside the deletion transaction to roll it back: a blocking order exists. */
class BlockedDuringDeletion extends Error {}
/** Thrown inside the deletion transaction to roll it back: the request is no longer PENDING (e.g. cancelled). */
class RequestNoLongerPending extends Error {}

const AUDIT_MODULE = 'USERS';
const ENTITY_TYPE = 'ACCOUNT_DELETION_REQUEST';

type RequestRow = Prisma.AccountDeletionRequestGetPayload<Record<string, never>>;

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function snapshot(value: unknown): BlockingOrder[] {
  return Array.isArray(value) ? (value as BlockingOrder[]) : [];
}

function toCustomerView(row: RequestRow): CustomerDeletionRequestView {
  return {
    id: row.id,
    status: row.status,
    blockingOrderCount: row.blockingOrderCount,
    blockingOrders: snapshot(row.blockingOrders),
    lastEvaluatedAt: row.lastEvaluatedAt,
    requestedAt: row.requestedAt,
    resolvedAt: row.resolvedAt,
    resolutionReason: row.resolutionReason,
    cancellable: OPEN_DELETION_STATUSES.includes(row.status),
  };
}

function toAdminView(row: DeletionRequestWithUser): AdminDeletionRequestView {
  return {
    ...toCustomerView(row),
    userId: row.userId,
    customer: {
      id: row.user.id,
      fullName: row.user.fullName,
      phoneE164: row.user.phoneE164,
      email: row.user.email,
      accountDeleted: row.user.deletedAt !== null,
    },
    requestedIp: row.requestedIp,
    approvedAt: row.approvedAt,
    approvedBy: row.approvedBy,
    resolvedBy: row.resolvedBy,
    updatedAt: row.updatedAt,
  };
}

/**
 * Account-deletion workflow. A customer asking to delete their account is deleted immediately only when nothing
 * is in flight; otherwise a request is recorded (BLOCKED_BY_ACTIVE_ORDERS) and the account is left untouched.
 *
 * State machine (open = holds `open_user_id`, at most one per customer):
 *   (none) → COMPLETED                      no blocking orders: deleted at once (recorded for audit)
 *   (none) → BLOCKED_BY_ACTIVE_ORDERS       blocking orders exist
 *   BLOCKED ⇄ PENDING                       re-evaluation (orders finished / new blocking orders)
 *   BLOCKED | PENDING | APPROVED → CANCELLED   customer withdraws
 *   BLOCKED | PENDING → REJECTED            administrator, reason required
 *   PENDING → (APPROVED →) COMPLETED        administrator approves: re-checked, then deleted, atomically
 * CANCELLED, REJECTED and COMPLETED are final.
 */
export class AccountDeletionService {
  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly usersService: UsersService,
    private readonly usersRepository: UsersRepository,
    private readonly auditService: AuditService,
  ) {}

  // ---------------------------------------------------------------------------
  // Customer
  // ---------------------------------------------------------------------------

  async requestDeletion(userId: string, ctx: AuditActorContext): Promise<DeletionRequestOutcome> {
    const user = await this.usersRepository.getUserById(userId);
    if (!user) throw AppError.notFound('User not found');
    if (user.deletedAt !== null) return { deleted: true, deletedAt: user.deletedAt };
    if (user.role !== UserRole.CUSTOMER) {
      throw AppError.forbidden('Administrator accounts cannot be deleted from the app.');
    }

    const open = await this.repository.findOpenByUser(userId);
    if (open) {
      return { deleted: false, request: toCustomerView(await this.reevaluate(open, ctx)) };
    }

    const evaluation = await this.repository.evaluate(userId);
    if (evaluation.count === 0) {
      const deleted = await this.deleteNow(userId, ctx, (tx, now) =>
        this.repository.createCompleted(tx, { id: generateUuidV7(), userId, ip: ctx.ipAddress ?? null, now }).then(() => undefined),
      );
      if (deleted) return { deleted: true, deletedAt: deleted.deletedAt };
      // A blocking order appeared while deleting: nothing was changed, fall through to a blocked request.
    }

    return { deleted: false, request: toCustomerView(await this.createBlocked(userId, ctx)) };
  }

  async getStatus(userId: string, ctx: AuditActorContext): Promise<CustomerDeletionRequestView> {
    let row = await this.repository.findLatestByUser(userId);
    if (!row) throw AppError.notFound('No account deletion request found');
    row = await this.reevaluate(row, ctx);
    return toCustomerView(row);
  }

  async cancel(userId: string, reason: string | null, ctx: AuditActorContext): Promise<CustomerDeletionRequestView> {
    const cancelled = await this.repository.cancelOpen(userId, reason, new Date());
    const latest = await this.repository.findLatestByUser(userId);
    if (!latest) throw AppError.notFound('No account deletion request found');
    if (!cancelled) {
      throw AppError.conflict('This account deletion request is already resolved and cannot be cancelled', {
        reason: DeletionConflict.NOT_CANCELLABLE,
        status: latest.status,
      });
    }
    await this.audit(ctx, 'ACCOUNT_DELETION_CANCELLED', latest.id, null, { status: latest.status });
    return toCustomerView(latest);
  }

  // ---------------------------------------------------------------------------
  // Administrator
  // ---------------------------------------------------------------------------

  async list(query: DeletionRequestListQuery, ctx: AuditActorContext): Promise<Paginated<AdminDeletionRequestView>> {
    const { items, total } = await this.repository.list({ status: query.status, ...toSkipTake(query) });

    // Open rows are re-evaluated so the list never shows a stale blocking count.
    const open = items.filter((row) => EVALUABLE_DELETION_STATUSES.includes(row.status));
    const evaluations = await this.repository.evaluateMany([...new Set(open.map((row) => row.userId))]);
    const refreshed = await Promise.all(
      items.map(async (row) => {
        if (!EVALUABLE_DELETION_STATUSES.includes(row.status)) return row;
        const evaluation = evaluations.get(row.userId);
        if (!evaluation || !this.changed(row, evaluation)) return row;
        return (await this.applyAndReload(row, evaluation, ctx)) ?? row;
      }),
    );
    return { items: refreshed.map(toAdminView), pagination: toPagination(query, total) };
  }

  async getById(id: string, ctx: AuditActorContext): Promise<AdminDeletionRequestView> {
    const row = await this.repository.findById(id);
    if (!row) throw AppError.notFound('Account deletion request not found');
    if (EVALUABLE_DELETION_STATUSES.includes(row.status)) {
      const evaluation = await this.repository.evaluate(row.userId);
      if (this.changed(row, evaluation)) return toAdminView((await this.applyAndReload(row, evaluation, ctx)) ?? row);
    }
    return toAdminView(row);
  }

  /** Re-checks the orders, then deletes the account and completes the request in one transaction. */
  async approve(id: string, note: string | null, ctx: AuditActorContext): Promise<AdminDeletionRequestView> {
    const current = await this.getById(id, ctx);

    if (current.status === AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS) {
      throw AppError.conflict('The customer still has active orders; the account cannot be deleted yet', {
        reason: DeletionConflict.BLOCKED,
        blockingOrderCount: current.blockingOrderCount,
      });
    }
    if (current.status !== AccountDeletionStatus.PENDING) {
      throw this.invalidTransition(current.status, AccountDeletionStatus.COMPLETED);
    }

    const adminId = ctx.adminId;
    let outcome: { deletedAt: Date; recorded: boolean } | null;
    try {
      outcome = await this.deleteNow(current.userId, ctx, async (tx, now) => {
        const done = await this.repository.completeApproved(tx, id, adminId, note, now);
        if (!done) throw new RequestNoLongerPending();
      });
    } catch (error) {
      if (error instanceof RequestNoLongerPending) {
        const latest = await this.repository.findById(id);
        throw this.invalidTransition(latest?.status ?? current.status, AccountDeletionStatus.COMPLETED);
      }
      throw error;
    }

    if (outcome !== null && !outcome.recorded) {
      // A concurrent approval deleted the account first.
      const latest = await this.repository.findById(id);
      throw this.invalidTransition(latest?.status ?? current.status, AccountDeletionStatus.COMPLETED);
    }

    if (outcome === null) {
      // A blocking order appeared between the re-check and the deletion; the transaction was rolled back.
      const latest = await this.getById(id, ctx);
      throw AppError.conflict('The customer still has active orders; the account cannot be deleted yet', {
        reason: DeletionConflict.BLOCKED,
        blockingOrderCount: latest.blockingOrderCount,
      });
    }

    await this.audit(ctx, 'ACCOUNT_DELETION_APPROVED', id, { status: AccountDeletionStatus.PENDING }, {
      status: AccountDeletionStatus.COMPLETED,
      customerId: current.userId,
    });
    const final = await this.repository.findById(id);
    return toAdminView(final as DeletionRequestWithUser);
  }

  async reject(id: string, reason: string, ctx: AuditActorContext): Promise<AdminDeletionRequestView> {
    const existing = await this.repository.findById(id);
    if (!existing) throw AppError.notFound('Account deletion request not found');

    const rejected = await this.repository.reject(id, ctx.adminId, reason, new Date());
    const latest = (await this.repository.findById(id)) as DeletionRequestWithUser;
    if (!rejected) throw this.invalidTransition(latest.status, AccountDeletionStatus.REJECTED);

    await this.audit(ctx, 'ACCOUNT_DELETION_REJECTED', id, { status: existing.status }, {
      status: AccountDeletionStatus.REJECTED,
      reason,
      customerId: existing.userId,
    });
    return toAdminView(latest);
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private invalidTransition(from: AccountDeletionStatus, to: AccountDeletionStatus): AppError {
    return AppError.conflict(`An account deletion request in status ${from} cannot move to ${to}`, {
      reason: DeletionConflict.INVALID_TRANSITION,
      from,
      to,
    });
  }

  private changed(row: RequestRow, evaluation: { count: number; orders: BlockingOrder[] }): boolean {
    const expected =
      evaluation.count > 0 ? AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS : AccountDeletionStatus.PENDING;
    if (row.status !== expected || row.blockingOrderCount !== evaluation.count) return true;
    return JSON.stringify(snapshot(row.blockingOrders)) !== JSON.stringify(evaluation.orders);
  }

  private async applyAndReload<T extends RequestRow>(
    row: T,
    evaluation: { count: number; orders: BlockingOrder[] },
    ctx: AuditActorContext,
  ): Promise<DeletionRequestWithUser | null> {
    const applied = await this.repository.applyEvaluation(row.id, evaluation, new Date());
    const reloaded = await this.repository.findById(row.id);
    if (applied && reloaded && reloaded.status !== row.status) {
      await this.audit(ctx, 'ACCOUNT_DELETION_REEVALUATED', row.id, { status: row.status }, {
        status: reloaded.status,
        blockingOrderCount: reloaded.blockingOrderCount,
      });
    }
    return reloaded;
  }

  /** Re-evaluates a customer's open request; returns the freshest row. */
  private async reevaluate(row: RequestRow, ctx: AuditActorContext): Promise<RequestRow> {
    if (!EVALUABLE_DELETION_STATUSES.includes(row.status)) return row;
    const evaluation = await this.repository.evaluate(row.userId);
    if (!this.changed(row, evaluation)) return row;
    return (await this.applyAndReload(row, evaluation, ctx)) ?? row;
  }

  /** Creates the BLOCKED request, or returns the open one when a concurrent request created it first. */
  private async createBlocked(userId: string, ctx: AuditActorContext): Promise<RequestRow> {
    const evaluation = await this.repository.evaluate(userId);
    const now = new Date();
    try {
      const created = await this.repository.createBlocked({
        id: generateUuidV7(),
        userId,
        ip: ctx.ipAddress ?? null,
        evaluation,
        now,
      });
      await this.audit(ctx, 'ACCOUNT_DELETION_REQUESTED', created.id, null, {
        status: created.status,
        blockingOrderCount: created.blockingOrderCount,
      });
      return created;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.repository.findOpenByUser(userId);
      if (!existing) throw AppError.conflict('An account deletion request is already being processed. Please retry.');
      return this.reevaluate(existing, ctx);
    }
  }

  /**
   * Deletes the account with the existing anonymization routine. Inside the transaction (after the account row is
   * locked) the orders are checked again; `record` stores the request outcome in the same transaction.
   * Returns the deletion time and whether this call performed it, or null when a blocking order exists (nothing was
   * changed).
   */
  private async deleteNow(
    userId: string,
    ctx: AuditActorContext,
    record: (tx: Prisma.TransactionClient, now: Date) => Promise<void>,
  ): Promise<{ deletedAt: Date; recorded: boolean } | null> {
    const now = new Date();
    let recorded = false;
    try {
      const result = await this.usersService.deleteAccount(userId, {
        afterClaim: async (tx) => {
          const evaluation = (await evaluateBlockingOrders(tx, [userId])).get(userId);
          if (evaluation && evaluation.count > 0) throw new BlockedDuringDeletion();
        },
        beforeCommit: async (tx) => {
          await record(tx, now);
          recorded = true;
        },
      });
      // Only the call that actually deleted the account is audited; a concurrent or repeated request is a no-op.
      if (ctx.adminId === userId && recorded) {
        await this.audit(ctx, 'ACCOUNT_DELETION_COMPLETED', null, null, { customerId: userId });
      }
      // recorded=false: the account was already deleted by a concurrent request, so nothing ran in this call.
      return { deletedAt: result.deletedAt, recorded };
    } catch (error) {
      if (error instanceof BlockedDuringDeletion) return null;
      throw error;
    }
  }

  private async audit(
    ctx: AuditActorContext,
    action: string,
    entityId: string | null,
    oldValue: Prisma.InputJsonValue | null,
    newValue: Prisma.InputJsonValue | null,
  ): Promise<void> {
    try {
      await this.auditService.log({ ...ctx, action, module: AUDIT_MODULE, entityType: ENTITY_TYPE, entityId, oldValue, newValue });
    } catch (error) {
      logger.error(`Account deletion audit failed: ${action}`, error);
    }
  }
}
