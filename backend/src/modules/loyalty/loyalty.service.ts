import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import { LoyaltyTransactionType } from '../../generated/prisma/enums.js';
import {
  centsToAmount,
  centsToDecimalString,
  EARN_CENTS_PER_POINT,
  EARN_POINTS_PER_100,
  maxRedeemablePoints,
  POINT_VALUE_CENTS,
  POINTS_PER_CURRENCY_UNIT,
  pointsEarnedFor,
  pointsValueCents,
  toCents,
} from './loyalty.calculator.js';
import type {
  AdminLoyaltyTransactionRow,
  LoyaltyCustomerRow,
  LoyaltyDbClient,
  LoyaltyRepository,
  LoyaltyTransactionRow,
  OrderLedgerEntry,
} from './loyalty.repository.js';
import type {
  AdminLoyaltyCustomerDetail,
  AdminLoyaltyCustomerSummary,
  CheckoutLoyaltyQuote,
  LoyaltyOrderSource,
  LoyaltyRates,
  LoyaltySummaryResponse,
  LoyaltyTransactionResponse,
  PaginatedAdminLoyaltyCustomers,
  PaginatedAdminLoyaltyTransactions,
  PaginatedLoyaltyTransactions,
} from './loyalty.types.js';
import type {
  AdminLoyaltyCustomerListQuery,
  AdminLoyaltyTransactionListQuery,
  LoyaltyHistoryQuery,
} from './loyalty.validation.js';

export const LOYALTY_RATES: LoyaltyRates = {
  earnSpendAmount: centsToAmount(EARN_CENTS_PER_POINT * EARN_POINTS_PER_100),
  earnPoints: EARN_POINTS_PER_100,
  pointValue: centsToAmount(POINT_VALUE_CENTS),
  pointsPerCurrencyUnit: POINTS_PER_CURRENCY_UNIT,
};

/**
 * Owns every change to a customer's points. Each ledger operation runs inside the caller's
 * transaction (order placement, delivery or cancellation), so points move atomically with the order.
 */
export class LoyaltyService {
  constructor(private readonly loyaltyRepository: LoyaltyRepository) {}

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  /**
   * Validates the points a customer asked to spend against their live balance and the amount
   * payable. Nothing the client sends besides the point count is used.
   */
  async quoteCheckout(
    userId: string,
    input: { payableCents: number; eligibleCents: number; requestedPoints: number },
  ): Promise<CheckoutLoyaltyQuote & { discountCents: number }> {
    const availablePoints = await this.loyaltyRepository.getBalance(userId);
    const maxPoints = maxRedeemablePoints(availablePoints, input.payableCents);

    if (input.requestedPoints > maxPoints) {
      throw AppError.conflict(
        input.requestedPoints > availablePoints
          ? 'You do not have enough loyalty points for this amount.'
          : 'Loyalty points cannot exceed the amount payable for this order.',
        {
          reason: 'LOYALTY_POINTS_UNAVAILABLE',
          availablePoints,
          maxRedeemablePoints: maxPoints,
          requestedPoints: input.requestedPoints,
        },
      );
    }

    const discountCents = pointsValueCents(input.requestedPoints);
    return {
      availablePoints,
      maxRedeemablePoints: maxPoints,
      pointsApplied: input.requestedPoints,
      discountAmount: centsToAmount(discountCents),
      discountCents,
      pointValue: LOYALTY_RATES.pointValue,
      pointsToEarn: pointsEarnedFor(input.eligibleCents),
    };
  }

  /**
   * Spends points on a just-created order. The conditional debit is the authoritative check:
   * if another checkout spent the points first, this throws and the whole order rolls back.
   */
  async redeemForOrder(
    input: { userId: string; orderId: string; orderNumber: string; points: number },
    tx: LoyaltyDbClient,
  ): Promise<void> {
    if (input.points <= 0) return;

    const debited = await this.loyaltyRepository.debitIfAvailable(input.userId, input.points, tx);
    if (debited === 0) {
      throw AppError.conflict('You no longer have enough loyalty points for this order. Please review your checkout.', {
        reason: 'INSUFFICIENT_LOYALTY_POINTS',
      });
    }

    await this.record(
      {
        userId: input.userId,
        orderId: input.orderId,
        type: LoyaltyTransactionType.REDEEM,
        pointsDelta: -input.points,
        monetaryAmount: centsToDecimalString(pointsValueCents(input.points)),
        description: `Used on order ${input.orderNumber}`,
        idempotencyKey: `REDEEM:${input.orderId}`,
        createdBy: input.userId,
      },
      tx,
    );
  }

  // ---------------------------------------------------------------------------
  // Order lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Credits the points a delivered order earned. Eligible amount = products after product
   * discounts; the delivery fee and any loyalty discount are not part of it. Returns the points
   * credited (0 when already credited or nothing was earned).
   */
  async awardForDeliveredOrder(order: LoyaltyOrderSource, actorId: string | null, tx: LoyaltyDbClient): Promise<number> {
    const idempotencyKey = `EARN:${order.id}`;
    if (await this.loyaltyRepository.hasTransaction(idempotencyKey, tx)) return 0;

    const eligibleCents = Math.max(0, toCents(order.subtotalAmount) - toCents(order.discountAmount));
    const points = pointsEarnedFor(eligibleCents);
    if (points === 0) return 0;

    await this.loyaltyRepository.ensureAccount(order.userId, tx);
    await this.loyaltyRepository.credit(order.userId, points, tx);
    await this.record(
      {
        userId: order.userId,
        orderId: order.id,
        type: LoyaltyTransactionType.EARN,
        pointsDelta: points,
        monetaryAmount: centsToDecimalString(eligibleCents),
        description: `Order ${order.orderNumber} delivered`,
        idempotencyKey,
        createdBy: actorId,
      },
      tx,
    );
    return points;
  }

  /**
   * Undoes every loyalty effect of an invalidated order: returns redeemed points and takes back
   * earned points. Each entry is reversed at most once (unique `reversed_transaction_id`).
   */
  async reverseOrder(
    order: { id: string; userId: string; orderNumber: string },
    actorId: string | null,
    tx: LoyaltyDbClient,
  ): Promise<void> {
    const entries = await this.loyaltyRepository.findOrderEntries(order.id, tx);
    const reversed = new Set(entries.map((entry) => entry.reversedTransactionId).filter(Boolean));
    const pending = entries
      .filter((entry) => entry.type !== LoyaltyTransactionType.REVERSAL && !reversed.has(entry.id))
      // Return spent points before taking earned ones back, so the balance can cover the debit.
      .sort((a, b) => a.pointsDelta - b.pointsDelta);

    for (const entry of pending) {
      await this.reverseEntry(order, entry, actorId, tx);
    }
  }

  // ---------------------------------------------------------------------------
  // Customer reads
  // ---------------------------------------------------------------------------

  async getSummary(userId: string): Promise<LoyaltySummaryResponse> {
    const balance = await this.loyaltyRepository.getBalance(userId);
    return {
      balance,
      balanceValue: centsToAmount(pointsValueCents(balance)),
      currency: STORE_CURRENCY,
      rates: LOYALTY_RATES,
    };
  }

  async getHistory(userId: string, query: LoyaltyHistoryQuery): Promise<PaginatedLoyaltyTransactions> {
    const { items, total } = await this.loyaltyRepository.listForUser(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return { items: items.map(toTransactionResponse), pagination: paginate(total, query) };
  }

  // ---------------------------------------------------------------------------
  // Admin reads
  // ---------------------------------------------------------------------------

  async listCustomers(query: AdminLoyaltyCustomerListQuery): Promise<PaginatedAdminLoyaltyCustomers> {
    const { items, total } = await this.loyaltyRepository.listCustomers({
      search: query.search,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return { items: items.map(toCustomerSummary), pagination: paginate(total, query), currency: STORE_CURRENCY };
  }

  async getCustomer(userId: string): Promise<AdminLoyaltyCustomerDetail> {
    const customer = await this.loyaltyRepository.findCustomer(userId);
    if (!customer) {
      throw AppError.notFound('Customer not found');
    }

    const sums = await this.loyaltyRepository.sumByType(userId);
    const sumOf = (type: LoyaltyTransactionType) => sums.find((row) => row.type === type)?.points ?? 0;

    return {
      ...toCustomerSummary(customer),
      currency: STORE_CURRENCY,
      totals: {
        earned: sumOf(LoyaltyTransactionType.EARN),
        redeemed: -sumOf(LoyaltyTransactionType.REDEEM),
        reversed: sumOf(LoyaltyTransactionType.REVERSAL),
      },
    };
  }

  async listTransactions(query: AdminLoyaltyTransactionListQuery): Promise<PaginatedAdminLoyaltyTransactions> {
    const { items, total } = await this.loyaltyRepository.listTransactions({
      userId: query.userId,
      search: query.search,
      type: query.type,
      from: query.from,
      to: query.to,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return {
      items: items.map(toAdminTransactionResponse),
      pagination: paginate(total, query),
      currency: STORE_CURRENCY,
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async reverseEntry(
    order: { id: string; userId: string; orderNumber: string },
    entry: OrderLedgerEntry,
    actorId: string | null,
    tx: LoyaltyDbClient,
  ): Promise<void> {
    const delta = -entry.pointsDelta;

    if (delta > 0) {
      await this.loyaltyRepository.ensureAccount(order.userId, tx);
      await this.loyaltyRepository.credit(order.userId, delta, tx);
    } else if ((await this.loyaltyRepository.debitIfAvailable(order.userId, -delta, tx)) === 0) {
      throw AppError.conflict(
        'The points earned on this order have already been spent, so they cannot be reversed automatically.',
        { reason: 'LOYALTY_REVERSAL_INSUFFICIENT_BALANCE', pointsToReverse: -delta },
      );
    }

    await this.record(
      {
        userId: order.userId,
        orderId: order.id,
        type: LoyaltyTransactionType.REVERSAL,
        pointsDelta: delta,
        monetaryAmount: entry.monetaryAmount === null ? null : entry.monetaryAmount.toString(),
        description:
          entry.type === LoyaltyTransactionType.REDEEM
            ? `Points returned — order ${order.orderNumber} cancelled`
            : `Order ${order.orderNumber} reversal`,
        idempotencyKey: `REVERSAL:${entry.id}`,
        reversedTransactionId: entry.id,
        createdBy: actorId,
      },
      tx,
    );
  }

  /** Writes the ledger row with the balance it left behind; runs after the balance update. */
  private async record(
    data: {
      userId: string;
      orderId: string;
      type: LoyaltyTransactionType;
      pointsDelta: number;
      monetaryAmount: string | null;
      description: string;
      idempotencyKey: string;
      reversedTransactionId?: string;
      createdBy: string | null;
    },
    tx: LoyaltyDbClient,
  ): Promise<void> {
    const balanceAfter = await this.loyaltyRepository.getBalance(data.userId, tx);
    await this.loyaltyRepository.createTransaction({ id: generateUuidV7(), ...data, balanceAfter }, tx);
  }
}

function paginate(total: number, query: { page: number; limit: number }) {
  return { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) };
}

function toTransactionResponse(row: LoyaltyTransactionRow): LoyaltyTransactionResponse {
  return {
    id: row.id,
    type: row.type,
    pointsDelta: row.pointsDelta,
    balanceAfter: row.balanceAfter,
    monetaryAmount: row.monetaryAmount === null ? null : Number(row.monetaryAmount),
    description: row.description,
    order: row.order ? { id: row.order.id, orderNumber: row.order.orderNumber } : null,
    reversedType: row.reversedTransaction?.type ?? null,
    createdAt: row.createdAt,
  };
}

function toAdminTransactionResponse(row: AdminLoyaltyTransactionRow) {
  return {
    ...toTransactionResponse(row),
    customer: {
      id: row.user.id,
      fullName: row.user.fullName,
      phoneE164: row.user.phoneE164,
      email: row.user.email,
    },
  };
}

function toCustomerSummary(row: LoyaltyCustomerRow): AdminLoyaltyCustomerSummary {
  const balance = row.loyaltyAccount?.balance ?? 0;
  return {
    customer: { id: row.id, fullName: row.fullName, phoneE164: row.phoneE164, email: row.email },
    balance,
    balanceValue: centsToAmount(pointsValueCents(balance)),
  };
}
