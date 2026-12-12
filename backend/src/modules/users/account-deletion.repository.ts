import type { PrismaClient } from '../../database/prisma.js';
import type { AccountDeletionRequest, Prisma } from '../../generated/prisma/client.js';
import { AccountDeletionStatus, OrderStatus, ReturnRequestStatus } from '../../generated/prisma/enums.js';
import { CURRENT_ORDER_STATUSES } from '../orders/orders.service.js';

/** Statuses in which a request is "open": it holds `open_user_id`, so a customer has at most one. */
export const OPEN_DELETION_STATUSES: AccountDeletionStatus[] = [
  AccountDeletionStatus.PENDING,
  AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS,
  AccountDeletionStatus.APPROVED,
];

/** Statuses the customer or the re-evaluation may still move (APPROVED never rests: approval completes atomically). */
export const EVALUABLE_DELETION_STATUSES: AccountDeletionStatus[] = [
  AccountDeletionStatus.PENDING,
  AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS,
];

/**
 * A delivered order whose return is still being processed keeps the account: the customer is still owed a refund or
 * must still hand the goods back. (Business assumption, see docs/api/account-deletion.md.)
 */
export const OPEN_RETURN_STATUSES: ReturnRequestStatus[] = [
  ReturnRequestStatus.PENDING,
  ReturnRequestStatus.APPROVED,
  ReturnRequestStatus.RETURN_IN_PROGRESS,
  ReturnRequestStatus.RETURNED,
  ReturnRequestStatus.REFUND_PENDING,
];

/** Largest number of orders stored in the snapshot; `blockingOrderCount` always holds the true total. */
export const BLOCKING_SNAPSHOT_LIMIT = 50;

export interface BlockingOrder {
  id: string;
  orderNumber: string;
  status: string;
}

export interface Evaluation {
  count: number;
  orders: BlockingOrder[];
}

type OrderReader = Pick<Prisma.TransactionClient, 'order'>;

/** Orders that stop an account from being deleted, per user. One query per user set, not per user. */
export async function evaluateBlockingOrders(db: OrderReader, userIds: string[]): Promise<Map<string, Evaluation>> {
  const result = new Map<string, Evaluation>(userIds.map((id) => [id, { count: 0, orders: [] }]));
  if (userIds.length === 0) return result;

  const rows = await db.order.findMany({
    where: {
      userId: { in: userIds },
      OR: [
        { status: { in: CURRENT_ORDER_STATUSES } },
        { status: OrderStatus.DELIVERED, returnRequest: { is: { status: { in: OPEN_RETURN_STATUSES } } } },
      ],
    },
    select: { id: true, orderNumber: true, status: true, userId: true },
    orderBy: { createdAt: 'asc' },
  });

  for (const row of rows) {
    const entry = result.get(row.userId);
    if (!entry) continue;
    entry.count += 1;
    if (entry.orders.length < BLOCKING_SNAPSHOT_LIMIT) {
      entry.orders.push({ id: row.id, orderNumber: row.orderNumber, status: row.status });
    }
  }
  return result;
}

export type DeletionRequestWithUser = AccountDeletionRequest & {
  user: { id: string; fullName: string; phoneE164: string; email: string | null; deletedAt: Date | null };
};

const WITH_USER = {
  user: { select: { id: true, fullName: true, phoneE164: true, email: true, deletedAt: true } },
} as const;

export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  get client(): PrismaClient {
    return this.prisma;
  }

  evaluate(userId: string): Promise<Evaluation> {
    return evaluateBlockingOrders(this.prisma, [userId]).then((map) => map.get(userId) as Evaluation);
  }

  evaluateMany(userIds: string[]): Promise<Map<string, Evaluation>> {
    return evaluateBlockingOrders(this.prisma, userIds);
  }

  findOpenByUser(userId: string): Promise<AccountDeletionRequest | null> {
    return this.prisma.accountDeletionRequest.findFirst({ where: { openUserId: userId } });
  }

  findLatestByUser(userId: string): Promise<AccountDeletionRequest | null> {
    return this.prisma.accountDeletionRequest.findFirst({
      where: { userId },
      orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    });
  }

  findById(id: string): Promise<DeletionRequestWithUser | null> {
    return this.prisma.accountDeletionRequest.findUnique({ where: { id }, include: WITH_USER });
  }

  /** Throws a unique-constraint error (P2002) when the customer already has an open request (concurrent creation). */
  createBlocked(data: {
    id: string;
    userId: string;
    ip: string | null;
    evaluation: Evaluation;
    now: Date;
  }): Promise<AccountDeletionRequest> {
    return this.prisma.accountDeletionRequest.create({
      data: {
        id: data.id,
        userId: data.userId,
        openUserId: data.userId,
        status: AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS,
        blockingOrders: data.evaluation.orders as unknown as Prisma.InputJsonValue,
        blockingOrderCount: data.evaluation.count,
        lastEvaluatedAt: data.now,
        requestedAt: data.now,
        requestedIp: data.ip,
      },
    });
  }

  /** Records the deletion of an unblocked account (inside the deletion transaction). */
  async createCompleted(
    tx: Prisma.TransactionClient,
    data: { id: string; userId: string; ip: string | null; now: Date },
  ): Promise<AccountDeletionRequest> {
    // A stale open request (created concurrently) is closed by this deletion; the new row is the record.
    await tx.accountDeletionRequest.updateMany({
      where: { userId: data.userId, openUserId: data.userId },
      data: {
        status: AccountDeletionStatus.CANCELLED,
        openUserId: null,
        resolvedAt: data.now,
        resolvedBy: data.userId,
        resolutionReason: 'Superseded by immediate deletion',
      },
    });
    return tx.accountDeletionRequest.create({
      data: {
        id: data.id,
        userId: data.userId,
        openUserId: null,
        status: AccountDeletionStatus.COMPLETED,
        blockingOrders: [] as unknown as Prisma.InputJsonValue,
        blockingOrderCount: 0,
        lastEvaluatedAt: data.now,
        requestedAt: data.now,
        requestedIp: data.ip,
        approvedAt: data.now,
        resolvedAt: data.now,
        resolvedBy: data.userId,
        resolutionReason: 'Completed immediately: no blocking orders',
      },
    });
  }

  /**
   * Stores a new evaluation, only while the request is still PENDING/BLOCKED, so it can never overwrite a
   * concurrent cancel, rejection or completion. Returns whether the row was updated.
   */
  async applyEvaluation(id: string, evaluation: Evaluation, now: Date): Promise<boolean> {
    const result = await this.prisma.accountDeletionRequest.updateMany({
      where: { id, status: { in: EVALUABLE_DELETION_STATUSES } },
      data: {
        status: evaluation.count > 0 ? AccountDeletionStatus.BLOCKED_BY_ACTIVE_ORDERS : AccountDeletionStatus.PENDING,
        blockingOrders: evaluation.orders as unknown as Prisma.InputJsonValue,
        blockingOrderCount: evaluation.count,
        lastEvaluatedAt: now,
      },
    });
    return result.count === 1;
  }

  /** Closes an open request owned by `userId` (customer cancel). Returns whether it was open. */
  async cancelOpen(userId: string, reason: string | null, now: Date): Promise<boolean> {
    const result = await this.prisma.accountDeletionRequest.updateMany({
      where: { userId, openUserId: userId, status: { in: OPEN_DELETION_STATUSES } },
      data: {
        status: AccountDeletionStatus.CANCELLED,
        openUserId: null,
        resolvedAt: now,
        resolvedBy: userId,
        resolutionReason: reason,
      },
    });
    return result.count === 1;
  }

  /** Administrator rejection; only PENDING/BLOCKED requests can be rejected. */
  async reject(id: string, adminId: string, reason: string, now: Date): Promise<boolean> {
    const result = await this.prisma.accountDeletionRequest.updateMany({
      where: { id, status: { in: EVALUABLE_DELETION_STATUSES } },
      data: {
        status: AccountDeletionStatus.REJECTED,
        openUserId: null,
        resolvedAt: now,
        resolvedBy: adminId,
        resolutionReason: reason,
      },
    });
    return result.count === 1;
  }

  /** Approval and completion in one step (inside the deletion transaction): only a PENDING request completes. */
  async completeApproved(
    tx: Prisma.TransactionClient,
    id: string,
    adminId: string,
    note: string | null,
    now: Date,
  ): Promise<boolean> {
    const result = await tx.accountDeletionRequest.updateMany({
      where: { id, status: AccountDeletionStatus.PENDING },
      data: {
        status: AccountDeletionStatus.COMPLETED,
        openUserId: null,
        approvedAt: now,
        approvedBy: adminId,
        resolvedAt: now,
        resolvedBy: adminId,
        resolutionReason: note,
      },
    });
    return result.count === 1;
  }

  async list(query: {
    status?: AccountDeletionStatus;
    skip: number;
    take: number;
  }): Promise<{ items: DeletionRequestWithUser[]; total: number }> {
    const where: Prisma.AccountDeletionRequestWhereInput = query.status ? { status: query.status } : {};
    const [items, total] = await Promise.all([
      this.prisma.accountDeletionRequest.findMany({
        where,
        include: WITH_USER,
        orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.accountDeletionRequest.count({ where }),
    ]);
    return { items, total };
  }
}
