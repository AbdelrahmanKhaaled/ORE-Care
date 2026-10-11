import type { Prisma } from '../../generated/prisma/client.js';
import { type DiscountType, OrderStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type CouponsDbClient = PrismaClient | Prisma.TransactionClient;

const couponSelect = {
  id: true,
  code: true,
  description: true,
  discountType: true,
  discountValue: true,
  maxDiscountAmount: true,
  minOrderAmount: true,
  usageLimitTotal: true,
  usageLimitPerUser: true,
  timesUsed: true,
  startsAt: true,
  endsAt: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  deletedAt: true,
} satisfies Prisma.CouponSelect;

export type CouponRecord = Prisma.CouponGetPayload<{ select: typeof couponSelect }>;

const redemptionSelect = {
  id: true,
  couponId: true,
  discountAmount: true,
  createdAt: true,
  user: { select: { id: true, fullName: true, phoneE164: true } },
  order: { select: { id: true, orderNumber: true, status: true, totalAmount: true, couponCode: true } },
  coupon: { select: { code: true } },
} satisfies Prisma.CouponRedemptionSelect;

export type CouponRedemptionRecord = Prisma.CouponRedemptionGetPayload<{ select: typeof redemptionSelect }>;

/** Redemptions that count against the limits: the order was not cancelled. */
const COUNTED_REDEMPTION = { order: { status: { not: OrderStatus.CANCELLED } } } satisfies Prisma.CouponRedemptionWhereInput;

export type CouponStatusFilter = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'EXHAUSTED' | 'INACTIVE';

export interface CouponListFilters {
  search?: string;
  type?: DiscountType;
  status?: CouponStatusFilter;
  now: Date;
  skip: number;
  take: number;
}

export interface RedemptionListFilters {
  couponId?: string;
  search?: string;
  from?: Date;
  to?: Date;
  skip: number;
  take: number;
}

export class CouponsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // ---------------------------------------------------------------------------
  // Lookups
  // ---------------------------------------------------------------------------

  async findById(id: string, db: CouponsDbClient = this.prisma): Promise<CouponRecord | null> {
    return db.coupon.findUnique({ where: { id }, select: couponSelect });
  }

  async findByCode(code: string): Promise<CouponRecord | null> {
    return this.prisma.coupon.findUnique({ where: { code }, select: couponSelect });
  }

  /** The customer's redemptions of a coupon on orders that were not cancelled. */
  async countUserRedemptions(couponId: string, userId: string, db: CouponsDbClient = this.prisma): Promise<number> {
    return db.couponRedemption.count({ where: { couponId, userId, ...COUNTED_REDEMPTION } });
  }

  // ---------------------------------------------------------------------------
  // Cart
  // ---------------------------------------------------------------------------

  async setCartCoupon(cartId: string, couponId: string | null): Promise<void> {
    await this.prisma.cart.update({ where: { id: cartId }, data: { couponId }, select: { id: true } });
  }

  /**
   * Detaches the coupon from the cart only if it is still the one being redeemed. The write locks the
   * user's single cart row, so two checkouts of the same customer redeem one after the other.
   */
  async detachCartCoupon(cartId: string, couponId: string, db: CouponsDbClient): Promise<number> {
    const result = await db.cart.updateMany({ where: { id: cartId, couponId }, data: { couponId: null } });
    return result.count;
  }

  // ---------------------------------------------------------------------------
  // Redemption
  // ---------------------------------------------------------------------------

  /**
   * Counts one use only while the total limit allows it. The check and the increment are a single
   * conditional UPDATE, and the row lock it takes serializes concurrent redemptions of the coupon.
   */
  async claimUsage(couponId: string, db: CouponsDbClient): Promise<number> {
    const result = await db.coupon.updateMany({
      where: {
        id: couponId,
        deletedAt: null,
        OR: [{ usageLimitTotal: null }, { timesUsed: { lt: db.coupon.fields.usageLimitTotal } }],
      },
      data: { timesUsed: { increment: 1 } },
    });
    return result.count;
  }

  async releaseUsage(couponId: string, db: CouponsDbClient): Promise<void> {
    await db.coupon.updateMany({
      where: { id: couponId, timesUsed: { gt: 0 } },
      data: { timesUsed: { decrement: 1 } },
    });
  }

  async createRedemption(data: Prisma.CouponRedemptionUncheckedCreateInput, db: CouponsDbClient): Promise<void> {
    await db.couponRedemption.create({ data, select: { id: true } });
  }

  async findRedemptionByOrder(
    orderId: string,
    db: CouponsDbClient,
  ): Promise<{ id: string; couponId: string } | null> {
    return db.couponRedemption.findUnique({ where: { orderId }, select: { id: true, couponId: true } });
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  async list(filters: CouponListFilters): Promise<{ items: CouponRecord[]; total: number }> {
    const where = this.buildListWhere(filters);
    const [items, total] = await Promise.all([
      this.prisma.coupon.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: couponSelect,
      }),
      this.prisma.coupon.count({ where }),
    ]);
    return { items, total };
  }

  async create(data: Prisma.CouponUncheckedCreateInput): Promise<CouponRecord> {
    return this.prisma.coupon.create({ data, select: couponSelect });
  }

  async update(id: string, data: Prisma.CouponUncheckedUpdateInput): Promise<CouponRecord> {
    return this.prisma.coupon.update({ where: { id }, data, select: couponSelect });
  }

  async countRedemptions(couponId: string): Promise<number> {
    return this.prisma.couponRedemption.count({ where: { couponId } });
  }

  async getUsage(couponId: string): Promise<{
    redemptions: number;
    totalRedemptions: number;
    uniqueCustomers: number;
    totalDiscountCents: number;
  }> {
    const counted = { couponId, ...COUNTED_REDEMPTION };
    const [redemptions, totalRedemptions, customers, sum] = await Promise.all([
      this.prisma.couponRedemption.count({ where: counted }),
      this.prisma.couponRedemption.count({ where: { couponId } }),
      this.prisma.couponRedemption.groupBy({ by: ['userId'], where: counted }),
      this.prisma.couponRedemption.aggregate({ where: counted, _sum: { discountAmount: true } }),
    ]);
    return {
      redemptions,
      totalRedemptions,
      uniqueCustomers: customers.length,
      totalDiscountCents: Math.round(Number(sum._sum.discountAmount ?? 0) * 100),
    };
  }

  async listRedemptions(filters: RedemptionListFilters): Promise<{ items: CouponRedemptionRecord[]; total: number }> {
    const where: Prisma.CouponRedemptionWhereInput = {
      ...(filters.couponId && { couponId: filters.couponId }),
      ...((filters.from || filters.to) && {
        createdAt: { ...(filters.from && { gte: filters.from }), ...(filters.to && { lte: filters.to }) },
      }),
      ...(filters.search && {
        OR: [
          { order: { couponCode: { contains: filters.search.toUpperCase() } } },
          { order: { orderNumber: { contains: filters.search } } },
          { user: { fullName: { contains: filters.search } } },
          { user: { phoneE164: { contains: filters.search } } },
        ],
      }),
    };
    const [items, total] = await Promise.all([
      this.prisma.couponRedemption.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: redemptionSelect,
      }),
      this.prisma.couponRedemption.count({ where }),
    ]);
    return { items, total };
  }

  private buildListWhere(filters: CouponListFilters): Prisma.CouponWhereInput {
    const { now } = filters;
    const started: Prisma.CouponWhereInput = { OR: [{ startsAt: null }, { startsAt: { lte: now } }] };
    const notEnded: Prisma.CouponWhereInput = { OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
    const exhausted: Prisma.CouponWhereInput = {
      usageLimitTotal: { not: null },
      timesUsed: { gte: this.prisma.coupon.fields.usageLimitTotal },
    };

    const byStatus: Record<CouponStatusFilter, Prisma.CouponWhereInput> = {
      INACTIVE: { isActive: false },
      EXPIRED: { isActive: true, endsAt: { lte: now } },
      SCHEDULED: { isActive: true, startsAt: { gt: now }, ...notEnded },
      EXHAUSTED: { isActive: true, AND: [started, notEnded, exhausted] },
      ACTIVE: { isActive: true, AND: [started, notEnded], NOT: exhausted },
    };

    return {
      deletedAt: null,
      ...(filters.search && { code: { contains: filters.search.toUpperCase() } }),
      ...(filters.type && { discountType: filters.type }),
      ...(filters.status && byStatus[filters.status]),
    };
  }
}
