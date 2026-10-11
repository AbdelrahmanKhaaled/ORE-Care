import { AppError } from '../../common/errors/AppError.js';
import { SlidingWindowRateLimiter, type RateLimitRule } from '../../common/utils/rate-limiter.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { DiscountType } from '../../generated/prisma/enums.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import {
  centsToDecimalString,
  type CouponEvaluation,
  type CouponRejectionReason,
  evaluateCoupon,
  toCents,
} from './coupons.calculator.js';
import type {
  CouponRecord,
  CouponRedemptionRecord,
  CouponsDbClient,
  CouponsRepository,
} from './coupons.repository.js';
import type {
  AdminCouponDetailResponse,
  AdminCouponRedemptionResponse,
  AdminCouponResponse,
  CartCouponResponse,
  CheckoutCouponQuote,
  CouponStatus,
} from './coupons.types.js';
import {
  type AdminCouponListQueryInput,
  type AdminCouponRedemptionListQueryInput,
  couponRuleIssues,
  type CreateCouponBodyInput,
  type UpdateCouponBodyInput,
} from './coupons.validation.js';

/** Failed code attempts allowed per customer, so codes cannot be guessed by brute force. */
export const COUPON_ATTEMPT_RULE: RateLimitRule = { limit: 10, windowMs: 15 * 60 * 1000 };

export interface CouponsServiceOptions {
  now?: () => Date;
  attemptLimiter?: SlidingWindowRateLimiter;
}

export class CouponsService {
  private readonly now: () => Date;
  private readonly attemptLimiter: SlidingWindowRateLimiter;

  constructor(
    private readonly couponsRepository: CouponsRepository,
    private readonly auditService?: AuditService,
    options: CouponsServiceOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.attemptLimiter = options.attemptLimiter ?? new SlidingWindowRateLimiter();
  }

  // ---------------------------------------------------------------------------
  // Cart
  // ---------------------------------------------------------------------------

  /**
   * Validates a code against the customer's cart and attaches it. A rejected code leaves the
   * cart's current coupon untouched.
   */
  async applyToCart(input: { cartId: string; userId: string; code: string; subtotalCents: number }): Promise<void> {
    const attemptKey = `coupon:${input.userId}`;
    const decision = this.attemptLimiter.consume([{ key: attemptKey, rule: COUPON_ATTEMPT_RULE }]);
    if (!decision.allowed) {
      throw AppError.tooManyRequests('Too many coupon attempts. Please wait a few minutes and try again.', {
        reason: 'COUPON_ATTEMPTS_EXCEEDED',
        retryAfterSeconds: Math.ceil(decision.retryAfterMs / 1000),
      });
    }

    const coupon = await this.couponsRepository.findByCode(input.code);
    const evaluation = await this.evaluate(coupon, input.userId, input.subtotalCents, 0);
    if (!evaluation.ok) {
      throw rejection(evaluation);
    }

    this.attemptLimiter.refund(attemptKey);
    await this.couponsRepository.setCartCoupon(input.cartId, (coupon as CouponRecord).id);
  }

  async removeFromCart(cartId: string): Promise<void> {
    await this.couponsRepository.setCartCoupon(cartId, null);
  }

  /** What the cart shows for its coupon right now; null when none is attached. */
  async describeForCart(
    couponId: string | null,
    userId: string,
    subtotalCents: number,
  ): Promise<CartCouponResponse | null> {
    if (!couponId) return null;
    const coupon = await this.couponsRepository.findById(couponId);
    if (!coupon) return null;

    const evaluation = await this.evaluate(coupon, userId, subtotalCents, 0);
    const base = {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: Number(coupon.discountValue),
      maxDiscountAmount: toNullableAmount(coupon.maxDiscountAmount),
      minOrderAmount: toNullableAmount(coupon.minOrderAmount),
      freeDelivery: coupon.discountType === DiscountType.FREE_DELIVERY,
    };

    if (evaluation.ok) {
      return {
        ...base,
        status: 'APPLIED',
        discountAmount: evaluation.discountCents / 100,
        reason: null,
        message: null,
        shortfallAmount: null,
      };
    }
    return {
      ...base,
      status: 'INVALID',
      discountAmount: 0,
      reason: evaluation.reason,
      message: rejectionMessage(evaluation),
      shortfallAmount: evaluation.shortfallCents === undefined ? null : evaluation.shortfallCents / 100,
    };
  }

  // ---------------------------------------------------------------------------
  // Checkout
  // ---------------------------------------------------------------------------

  /** Prices the cart's coupon for checkout; a coupon that no longer applies is refused with its reason. */
  async quoteForCheckout(input: {
    couponId: string;
    userId: string;
    subtotalCents: number;
    deliveryFeeCents: number;
  }): Promise<CheckoutCouponQuote> {
    const coupon = await this.couponsRepository.findById(input.couponId);
    const evaluation = await this.evaluate(coupon, input.userId, input.subtotalCents, input.deliveryFeeCents);
    if (!evaluation.ok) {
      throw rejection(evaluation, true);
    }
    const { id, code, discountType } = coupon as CouponRecord;
    return {
      couponId: id,
      code,
      discountType,
      discountCents: evaluation.discountCents,
      deliveryDiscountCents: evaluation.deliveryDiscountCents,
    };
  }

  /**
   * Redeems the quoted coupon for a new order inside the order transaction:
   * 1. detach it from the cart (locks the customer's cart row, serializing their checkouts),
   * 2. count the use against the total limit with a conditional update (locks the coupon row),
   * 3. re-validate the locked coupon and the per-customer limit, and require the quoted amounts,
   * 4. record the redemption (unique per order).
   * Any failure throws and rolls the whole order back, including the counted use.
   */
  async redeemForOrder(
    input: {
      quote: CheckoutCouponQuote;
      cartId: string;
      userId: string;
      orderId: string;
      subtotalCents: number;
      deliveryFeeCents: number;
    },
    tx: CouponsDbClient,
  ): Promise<void> {
    const { quote } = input;

    if ((await this.couponsRepository.detachCartCoupon(input.cartId, quote.couponId, tx)) !== 1) {
      throw couponChanged();
    }

    const claimed = await this.couponsRepository.claimUsage(quote.couponId, tx);
    const coupon = await this.couponsRepository.findById(quote.couponId, tx);
    if (claimed !== 1) {
      const evaluation = await this.evaluate(coupon, input.userId, input.subtotalCents, input.deliveryFeeCents, tx);
      throw evaluation.ok ? rejection({ ok: false, reason: 'COUPON_USAGE_LIMIT_REACHED' }, true) : rejection(evaluation, true);
    }

    // The use was just counted, so the limits are checked against the usage before it.
    const evaluation = await this.evaluate(
      coupon && { ...coupon, timesUsed: coupon.timesUsed - 1 },
      input.userId,
      input.subtotalCents,
      input.deliveryFeeCents,
      tx,
    );
    if (!evaluation.ok) {
      throw rejection(evaluation, true);
    }
    if (
      evaluation.discountCents !== quote.discountCents ||
      evaluation.deliveryDiscountCents !== quote.deliveryDiscountCents
    ) {
      throw couponChanged();
    }

    try {
      await this.couponsRepository.createRedemption(
        {
          id: generateUuidV7(),
          couponId: quote.couponId,
          userId: input.userId,
          orderId: input.orderId,
          discountAmount: centsToDecimalString(quote.discountCents + quote.deliveryDiscountCents),
        },
        tx,
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('This order already used a coupon.', { reason: 'COUPON_ALREADY_REDEEMED' });
      }
      throw error;
    }
  }

  /**
   * A cancelled order gives its use back to the coupon. The redemption row is kept for history;
   * limits only count redemptions whose order was not cancelled.
   */
  async releaseForOrder(orderId: string, tx: CouponsDbClient): Promise<void> {
    const redemption = await this.couponsRepository.findRedemptionByOrder(orderId, tx);
    if (!redemption) return;
    await this.couponsRepository.releaseUsage(redemption.couponId, tx);
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async listCoupons(query: AdminCouponListQueryInput) {
    const now = this.now();
    const { items, total } = await this.couponsRepository.list({
      search: query.search,
      type: query.type,
      status: query.status,
      now,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return {
      items: items.map((coupon) => toAdminCoupon(coupon, now)),
      pagination: toPagination(query, total),
    };
  }

  async getCoupon(id: string): Promise<AdminCouponDetailResponse> {
    const coupon = await this.findOrThrow(id);
    const usage = await this.couponsRepository.getUsage(id);
    return {
      ...toAdminCoupon(coupon, this.now()),
      usage: {
        redemptions: usage.redemptions,
        cancelledRedemptions: usage.totalRedemptions - usage.redemptions,
        uniqueCustomers: usage.uniqueCustomers,
        totalDiscount: usage.totalDiscountCents / 100,
        remainingUses:
          coupon.usageLimitTotal === null ? null : Math.max(0, coupon.usageLimitTotal - coupon.timesUsed),
      },
    };
  }

  async createCoupon(input: CreateCouponBodyInput, audit: AuditActorContext): Promise<AdminCouponDetailResponse> {
    await this.assertCodeAvailable(input.code);

    let created: CouponRecord;
    try {
      created = await this.couponsRepository.create({
        id: generateUuidV7(),
        code: input.code,
        description: input.description ?? null,
        discountType: input.discountType,
        discountValue: centsToDecimalString(toCents(input.discountValue)),
        maxDiscountAmount: toNullableDecimal(input.maxDiscountAmount),
        minOrderAmount: toNullableDecimal(input.minOrderAmount),
        usageLimitTotal: input.usageLimitTotal ?? null,
        usageLimitPerUser: input.usageLimitPerUser ?? null,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        isActive: input.isActive ?? true,
        createdBy: audit.adminId,
      });
    } catch (error) {
      throw mapDuplicateCode(error);
    }

    await this.auditService?.log({
      ...audit,
      action: 'COUPON_CREATED',
      module: 'COUPONS',
      entityType: 'Coupon',
      entityId: created.id,
      newValue: couponSnapshot(created),
    });
    return this.getCoupon(created.id);
  }

  async updateCoupon(
    id: string,
    input: UpdateCouponBodyInput,
    audit: AuditActorContext,
  ): Promise<AdminCouponDetailResponse> {
    const existing = await this.findOrThrow(id);

    if (input.code !== undefined && input.code !== existing.code) {
      if ((await this.couponsRepository.countRedemptions(id)) > 0) {
        throw AppError.conflict('The code of a coupon that was already used cannot be changed.', {
          reason: 'COUPON_CODE_LOCKED',
        });
      }
      await this.assertCodeAvailable(input.code);
    }

    const issues = couponRuleIssues({
      discountType: input.discountType ?? existing.discountType,
      discountValue: input.discountValue ?? Number(existing.discountValue),
      maxDiscountAmount:
        input.maxDiscountAmount !== undefined ? input.maxDiscountAmount : toNullableAmount(existing.maxDiscountAmount),
      usageLimitTotal: input.usageLimitTotal !== undefined ? input.usageLimitTotal : existing.usageLimitTotal,
      usageLimitPerUser: input.usageLimitPerUser !== undefined ? input.usageLimitPerUser : existing.usageLimitPerUser,
      startsAt: input.startsAt !== undefined ? input.startsAt : existing.startsAt,
      endsAt: input.endsAt !== undefined ? input.endsAt : existing.endsAt,
    });
    if (issues.length > 0) {
      throw AppError.validation(
        issues.map((issue) => ({ location: 'body', ...issue })),
        'Request validation failed',
      );
    }

    const data: Prisma.CouponUncheckedUpdateInput = {
      ...(input.code !== undefined && { code: input.code }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.discountType !== undefined && { discountType: input.discountType }),
      ...(input.discountValue !== undefined && { discountValue: centsToDecimalString(toCents(input.discountValue)) }),
      ...(input.maxDiscountAmount !== undefined && { maxDiscountAmount: toNullableDecimal(input.maxDiscountAmount) }),
      ...(input.minOrderAmount !== undefined && { minOrderAmount: toNullableDecimal(input.minOrderAmount) }),
      ...(input.usageLimitTotal !== undefined && { usageLimitTotal: input.usageLimitTotal }),
      ...(input.usageLimitPerUser !== undefined && { usageLimitPerUser: input.usageLimitPerUser }),
      ...(input.startsAt !== undefined && { startsAt: input.startsAt }),
      ...(input.endsAt !== undefined && { endsAt: input.endsAt }),
      ...(input.isActive !== undefined && { isActive: input.isActive }),
    };

    let updated: CouponRecord;
    try {
      updated = await this.couponsRepository.update(id, data);
    } catch (error) {
      throw mapDuplicateCode(error);
    }

    await this.auditService?.log({
      ...audit,
      action: 'COUPON_UPDATED',
      module: 'COUPONS',
      entityType: 'Coupon',
      entityId: id,
      oldValue: couponSnapshot(existing),
      newValue: couponSnapshot(updated),
    });
    return this.getCoupon(id);
  }

  async setCouponActive(id: string, isActive: boolean, audit: AuditActorContext): Promise<AdminCouponDetailResponse> {
    const existing = await this.findOrThrow(id);
    if (existing.isActive !== isActive) {
      await this.couponsRepository.update(id, { isActive });
      await this.auditService?.log({
        ...audit,
        action: isActive ? 'COUPON_ENABLED' : 'COUPON_DISABLED',
        module: 'COUPONS',
        entityType: 'Coupon',
        entityId: id,
        oldValue: { code: existing.code, isActive: existing.isActive },
        newValue: { code: existing.code, isActive },
      });
    }
    return this.getCoupon(id);
  }

  async listRedemptions(query: AdminCouponRedemptionListQueryInput) {
    const { items, total } = await this.couponsRepository.listRedemptions({
      couponId: query.couponId,
      search: query.search,
      from: query.from,
      to: query.to,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return { items: items.map(toRedemptionResponse), pagination: toPagination(query, total) };
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  private async evaluate(
    coupon: CouponRecord | null,
    userId: string,
    subtotalCents: number,
    deliveryFeeCents: number,
    db?: CouponsDbClient,
  ): Promise<CouponEvaluation> {
    const userRedemptions =
      coupon && coupon.usageLimitPerUser !== null
        ? await this.couponsRepository.countUserRedemptions(coupon.id, userId, db)
        : 0;
    return evaluateCoupon(coupon, { subtotalCents, deliveryFeeCents, userRedemptions, now: this.now() });
  }

  private async findOrThrow(id: string): Promise<CouponRecord> {
    const coupon = await this.couponsRepository.findById(id);
    if (!coupon || coupon.deletedAt) {
      throw AppError.notFound('Coupon not found');
    }
    return coupon;
  }

  private async assertCodeAvailable(code: string): Promise<void> {
    if (await this.couponsRepository.findByCode(code)) {
      throw duplicateCode();
    }
  }
}

// ---------------------------------------------------------------------------
// Customer-facing errors
// ---------------------------------------------------------------------------

const REJECTION_MESSAGES: Record<CouponRejectionReason, string> = {
  COUPON_NOT_FOUND: 'This coupon code is not valid. Check the code and try again.',
  COUPON_INACTIVE: 'This coupon is no longer active.',
  COUPON_NOT_STARTED: 'This coupon is not active yet.',
  COUPON_EXPIRED: 'This coupon has expired.',
  COUPON_USAGE_LIMIT_REACHED: 'This coupon has reached its usage limit.',
  COUPON_PER_USER_LIMIT_REACHED: 'You have already used this coupon the maximum number of times.',
  COUPON_MIN_ORDER_NOT_MET: 'Your cart does not meet the minimum order for this coupon.',
};

function rejectionMessage(evaluation: Extract<CouponEvaluation, { ok: false }>): string {
  if (evaluation.reason === 'COUPON_MIN_ORDER_NOT_MET' && evaluation.minOrderCents !== undefined) {
    return `Add ${formatAmount(evaluation.shortfallCents ?? 0)} more to use this coupon (minimum order ${formatAmount(evaluation.minOrderCents)}).`;
  }
  return REJECTION_MESSAGES[evaluation.reason];
}

function rejection(evaluation: Extract<CouponEvaluation, { ok: false }>, atCheckout = false): AppError {
  const message = rejectionMessage(evaluation);
  return AppError.conflict(atCheckout ? `Your coupon can no longer be used: ${message}` : message, {
    reason: evaluation.reason,
    ...(evaluation.minOrderCents !== undefined && { minOrderAmount: evaluation.minOrderCents / 100 }),
    ...(evaluation.shortfallCents !== undefined && { shortfallAmount: evaluation.shortfallCents / 100 }),
  });
}

function couponChanged(): AppError {
  return AppError.conflict('Your coupon changed while the order was being placed. Please review your checkout.', {
    reason: 'COUPON_CHANGED',
  });
}

function duplicateCode(): AppError {
  return AppError.conflict('A coupon with this code already exists', { reason: 'COUPON_CODE_TAKEN' });
}

function mapDuplicateCode(error: unknown): unknown {
  return isUniqueConstraintError(error) ? duplicateCode() : error;
}

function formatAmount(cents: number): string {
  return `${centsToDecimalString(cents)} ${STORE_CURRENCY}`;
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

export function couponStatus(coupon: CouponRecord, now: Date): CouponStatus {
  if (!coupon.isActive) return 'INACTIVE';
  if (coupon.endsAt && now >= coupon.endsAt) return 'EXPIRED';
  if (coupon.startsAt && now < coupon.startsAt) return 'SCHEDULED';
  if (coupon.usageLimitTotal !== null && coupon.timesUsed >= coupon.usageLimitTotal) return 'EXHAUSTED';
  return 'ACTIVE';
}

function toAdminCoupon(coupon: CouponRecord, now: Date): AdminCouponResponse {
  return {
    id: coupon.id,
    code: coupon.code,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: Number(coupon.discountValue),
    maxDiscountAmount: toNullableAmount(coupon.maxDiscountAmount),
    minOrderAmount: toNullableAmount(coupon.minOrderAmount),
    usageLimitTotal: coupon.usageLimitTotal,
    usageLimitPerUser: coupon.usageLimitPerUser,
    timesUsed: coupon.timesUsed,
    startsAt: coupon.startsAt,
    endsAt: coupon.endsAt,
    isActive: coupon.isActive,
    status: couponStatus(coupon, now),
    createdAt: coupon.createdAt,
    updatedAt: coupon.updatedAt,
  };
}

function toRedemptionResponse(redemption: CouponRedemptionRecord): AdminCouponRedemptionResponse {
  return {
    id: redemption.id,
    couponId: redemption.couponId,
    couponCode: redemption.order.couponCode ?? redemption.coupon.code,
    discountAmount: Number(redemption.discountAmount),
    createdAt: redemption.createdAt,
    customer: {
      id: redemption.user.id,
      fullName: redemption.user.fullName,
      phone: redemption.user.phoneE164,
    },
    order: {
      id: redemption.order.id,
      orderNumber: redemption.order.orderNumber,
      status: redemption.order.status,
      totalAmount: Number(redemption.order.totalAmount),
    },
  };
}

function couponSnapshot(coupon: CouponRecord) {
  return {
    code: coupon.code,
    description: coupon.description,
    discountType: coupon.discountType,
    discountValue: coupon.discountValue.toString(),
    maxDiscountAmount: coupon.maxDiscountAmount?.toString() ?? null,
    minOrderAmount: coupon.minOrderAmount?.toString() ?? null,
    usageLimitTotal: coupon.usageLimitTotal,
    usageLimitPerUser: coupon.usageLimitPerUser,
    startsAt: coupon.startsAt?.toISOString() ?? null,
    endsAt: coupon.endsAt?.toISOString() ?? null,
    isActive: coupon.isActive,
  };
}

function toNullableAmount(value: { toString(): string } | null): number | null {
  return value === null ? null : Number(value.toString());
}

function toNullableDecimal(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : centsToDecimalString(toCents(value));
}

function toPagination(query: { page: number; limit: number }, total: number) {
  return { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) };
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === 'P2002';
}
