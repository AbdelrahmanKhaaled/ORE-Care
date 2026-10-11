import type { Prisma } from '../../generated/prisma/client.js';
import { type LoyaltyTransactionType, UserRole } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type LoyaltyDbClient = PrismaClient | Prisma.TransactionClient;

const transactionSelect = {
  id: true,
  userId: true,
  type: true,
  pointsDelta: true,
  balanceAfter: true,
  monetaryAmount: true,
  description: true,
  createdAt: true,
  order: { select: { id: true, orderNumber: true } },
  reversedTransaction: { select: { type: true } },
} satisfies Prisma.LoyaltyTransactionSelect;

const adminTransactionSelect = {
  ...transactionSelect,
  user: { select: { id: true, fullName: true, phoneE164: true, email: true } },
} satisfies Prisma.LoyaltyTransactionSelect;

export type LoyaltyTransactionRow = Prisma.LoyaltyTransactionGetPayload<{ select: typeof transactionSelect }>;
export type AdminLoyaltyTransactionRow = Prisma.LoyaltyTransactionGetPayload<{
  select: typeof adminTransactionSelect;
}>;

const customerSelect = {
  id: true,
  fullName: true,
  phoneE164: true,
  email: true,
  loyaltyAccount: { select: { balance: true } },
} satisfies Prisma.UserSelect;

export type LoyaltyCustomerRow = Prisma.UserGetPayload<{ select: typeof customerSelect }>;

export interface OrderLedgerEntry {
  id: string;
  type: LoyaltyTransactionType;
  pointsDelta: number;
  monetaryAmount: Prisma.Decimal | null;
  reversedTransactionId: string | null;
}

export interface AdminTransactionFilters {
  userId?: string;
  search?: string;
  type?: LoyaltyTransactionType;
  from?: Date;
  to?: Date;
  skip: number;
  take: number;
}

export class LoyaltyRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // ---------------------------------------------------------------------------
  // Balance
  // ---------------------------------------------------------------------------

  async getBalance(userId: string, db: LoyaltyDbClient = this.prisma): Promise<number> {
    const account = await db.loyaltyAccount.findUnique({ where: { userId }, select: { balance: true } });
    return account?.balance ?? 0;
  }

  /** INSERT IGNORE: safe when two transactions credit a brand-new account at the same time. */
  async ensureAccount(userId: string, db: LoyaltyDbClient): Promise<void> {
    await db.loyaltyAccount.createMany({ data: [{ userId }], skipDuplicates: true });
  }

  async credit(userId: string, points: number, db: LoyaltyDbClient): Promise<number> {
    const result = await db.loyaltyAccount.updateMany({
      where: { userId },
      data: { balance: { increment: points } },
    });
    return result.count;
  }

  /**
   * One conditional UPDATE: it row-locks the account and only succeeds while the balance still
   * covers the debit, so concurrent spends can never take the balance below zero.
   */
  async debitIfAvailable(userId: string, points: number, db: LoyaltyDbClient): Promise<number> {
    const result = await db.loyaltyAccount.updateMany({
      where: { userId, balance: { gte: points } },
      data: { balance: { decrement: points } },
    });
    return result.count;
  }

  // ---------------------------------------------------------------------------
  // Ledger
  // ---------------------------------------------------------------------------

  async hasTransaction(idempotencyKey: string, db: LoyaltyDbClient): Promise<boolean> {
    const row = await db.loyaltyTransaction.findUnique({ where: { idempotencyKey }, select: { id: true } });
    return row !== null;
  }

  async findOrderEntries(orderId: string, db: LoyaltyDbClient): Promise<OrderLedgerEntry[]> {
    return db.loyaltyTransaction.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, type: true, pointsDelta: true, monetaryAmount: true, reversedTransactionId: true },
    });
  }

  async createTransaction(data: Prisma.LoyaltyTransactionUncheckedCreateInput, db: LoyaltyDbClient): Promise<void> {
    await db.loyaltyTransaction.create({ data, select: { id: true } });
  }

  async listForUser(
    userId: string,
    options: { skip: number; take: number },
  ): Promise<{ items: LoyaltyTransactionRow[]; total: number }> {
    const where = { userId };
    const [items, total] = await Promise.all([
      this.prisma.loyaltyTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: options.skip,
        take: options.take,
        select: transactionSelect,
      }),
      this.prisma.loyaltyTransaction.count({ where }),
    ]);
    return { items, total };
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async listTransactions(filters: AdminTransactionFilters): Promise<{ items: AdminLoyaltyTransactionRow[]; total: number }> {
    const where: Prisma.LoyaltyTransactionWhereInput = {
      ...(filters.userId !== undefined && { userId: filters.userId }),
      ...(filters.type !== undefined && { type: filters.type }),
      ...(filters.search !== undefined && {
        OR: [
          { user: { fullName: { contains: filters.search } } },
          { user: { phoneE164: { contains: filters.search } } },
          { user: { email: { contains: filters.search } } },
          { order: { orderNumber: { contains: filters.search } } },
        ],
      }),
      ...((filters.from !== undefined || filters.to !== undefined) && {
        createdAt: {
          ...(filters.from !== undefined && { gte: filters.from }),
          ...(filters.to !== undefined && { lte: filters.to }),
        },
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.loyaltyTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: adminTransactionSelect,
      }),
      this.prisma.loyaltyTransaction.count({ where }),
    ]);
    return { items, total };
  }

  async listCustomers(options: {
    search?: string;
    skip: number;
    take: number;
  }): Promise<{ items: LoyaltyCustomerRow[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      role: UserRole.CUSTOMER,
      deletedAt: null,
      ...(options.search !== undefined && {
        OR: [
          { fullName: { contains: options.search } },
          { phoneE164: { contains: options.search } },
          { email: { contains: options.search } },
        ],
      }),
    };

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ loyaltyAccount: { balance: 'desc' } }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: options.skip,
        take: options.take,
        select: customerSelect,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total };
  }

  async findCustomer(userId: string): Promise<LoyaltyCustomerRow | null> {
    return this.prisma.user.findFirst({
      where: { id: userId, role: UserRole.CUSTOMER },
      select: customerSelect,
    });
  }

  async sumByType(userId: string): Promise<Array<{ type: LoyaltyTransactionType; points: number }>> {
    const rows = await this.prisma.loyaltyTransaction.groupBy({
      by: ['type'],
      where: { userId },
      _sum: { pointsDelta: true },
    });
    return rows.map((row) => ({ type: row.type, points: row._sum.pointsDelta ?? 0 }));
  }
}
