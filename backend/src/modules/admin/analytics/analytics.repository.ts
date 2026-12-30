import type { Prisma } from '../../../generated/prisma/client.js';
import { OrderStatus, UserRole, type UserStatus } from '../../../generated/prisma/enums.js';
import type { PrismaClient } from '../../../database/prisma.js';
import { COMPLETED_ORDER_STATUSES } from '../dashboard/dashboard.repository.js';

export interface DateRange {
  from?: Date;
  to?: Date;
}

export interface OrderTimelineEntry {
  placedAt: Date;
  status: OrderStatus;
  totalAmount: number;
}

export interface ProductSales {
  productId: string;
  quantity: number;
  revenue: number;
}

export interface DeliveryLocationEntry {
  cityName: string;
  areaName: string;
  status: OrderStatus;
  totalAmount: number;
}

function dateFilter(range: DateRange): Prisma.DateTimeFilter | undefined {
  if (!range.from && !range.to) return undefined;
  return { ...(range.from && { gte: range.from }), ...(range.to && { lte: range.to }) };
}

function completedOrdersWhere(range: DateRange): Prisma.OrderWhereInput {
  const placedAt = dateFilter(range);
  return { status: { in: COMPLETED_ORDER_STATUSES }, ...(placedAt && { placedAt }) };
}

/** Only questionnaire answers that are the current answer of a skin profile. */
const currentResponseWhere = { skinProfiles: { some: {} } } satisfies Prisma.SkinQuestionnaireResponseWhereInput;

export class AnalyticsRepository {
  constructor(private readonly prisma: PrismaClient) {}

  // ---- sales ----

  async getCompletedOrderTotals(range: DateRange): Promise<{ count: number; revenue: number }> {
    const result = await this.prisma.order.aggregate({
      where: completedOrdersWhere(range),
      _count: { _all: true },
      _sum: { totalAmount: true },
    });
    return { count: result._count._all, revenue: Number(result._sum.totalAmount ?? 0) };
  }

  async countOrdersByStatus(range: DateRange): Promise<Array<{ status: OrderStatus; count: number }>> {
    const placedAt = dateFilter(range);
    const groups = await this.prisma.order.groupBy({
      by: ['status'],
      where: placedAt ? { placedAt } : {},
      _count: { _all: true },
    });
    return groups.map((g) => ({ status: g.status, count: g._count._all }));
  }

  /** Every order placed in the range, oldest first, for the sales trend. */
  async getOrderTimeline(range: DateRange): Promise<OrderTimelineEntry[]> {
    const placedAt = dateFilter(range);
    const rows = await this.prisma.order.findMany({
      where: placedAt ? { placedAt } : {},
      select: { placedAt: true, status: true, totalAmount: true },
      orderBy: { placedAt: 'asc' },
    });
    return rows.map((r) => ({ placedAt: r.placedAt, status: r.status, totalAmount: Number(r.totalAmount) }));
  }

  async countItemsSold(range: DateRange): Promise<number> {
    const result = await this.prisma.orderItem.aggregate({
      where: { order: completedOrdersWhere(range) },
      _sum: { quantity: true },
    });
    return result._sum.quantity ?? 0;
  }

  /** Units and revenue per product over completed orders, best sellers first. */
  async getProductSales(range: DateRange): Promise<ProductSales[]> {
    const groups = await this.prisma.orderItem.groupBy({
      by: ['productId'],
      where: { productId: { not: null }, order: completedOrdersWhere(range) },
      _sum: { quantity: true, lineTotal: true },
    });

    return groups
      .filter((g): g is typeof g & { productId: string } => g.productId !== null)
      .map((g) => ({
        productId: g.productId,
        quantity: g._sum.quantity ?? 0,
        revenue: Number(g._sum.lineTotal ?? 0),
      }))
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
  }

  /**
   * City and area of every delivery order placed in the range, cancelled ones excluded. They come
   * from the order's address snapshot, so renamed or deleted addresses keep their history.
   */
  async getDeliveryLocations(range: DateRange): Promise<DeliveryLocationEntry[]> {
    const placedAt = dateFilter(range);
    const rows = await this.prisma.orderDelivery.findMany({
      where: { order: { status: { not: OrderStatus.CANCELLED }, ...(placedAt && { placedAt }) } },
      select: { cityName: true, areaName: true, order: { select: { status: true, totalAmount: true } } },
    });
    return rows.map((r) => ({
      cityName: r.cityName,
      areaName: r.areaName,
      status: r.order.status,
      totalAmount: Number(r.order.totalAmount),
    }));
  }

  async getProductNames(ids: string[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async getProductCategoryLinks(
    productIds: string[],
  ): Promise<Array<{ productId: string; category: { id: string; name: string } }>> {
    if (productIds.length === 0) return [];
    return this.prisma.productCategory.findMany({
      where: { productId: { in: productIds }, category: { deletedAt: null } },
      select: { productId: true, category: { select: { id: true, name: true } } },
    });
  }

  // ---- customers ----

  async countCustomersByStatus(): Promise<Array<{ status: UserStatus; count: number }>> {
    const groups = await this.prisma.user.groupBy({
      by: ['status'],
      where: { role: UserRole.CUSTOMER, deletedAt: null },
      _count: { _all: true },
    });
    return groups.map((g) => ({ status: g.status, count: g._count._all }));
  }

  async countNewCustomers(range: DateRange): Promise<number> {
    const createdAt = dateFilter(range);
    return this.prisma.user.count({
      where: { role: UserRole.CUSTOMER, deletedAt: null, ...(createdAt && { createdAt }) },
    });
  }

  /** Sign-up dates of customers created in the range, oldest first. */
  async getCustomerSignupDates(range: DateRange): Promise<Date[]> {
    const createdAt = dateFilter(range);
    const rows = await this.prisma.user.findMany({
      where: { role: UserRole.CUSTOMER, deletedAt: null, ...(createdAt && { createdAt }) },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => r.createdAt);
  }

  /** Completed order count per customer. */
  async getOrdersPerCustomer(range: DateRange): Promise<number[]> {
    const groups = await this.prisma.order.groupBy({
      by: ['userId'],
      where: completedOrdersWhere(range),
      _count: { _all: true },
    });
    return groups.map((g) => g._count._all);
  }

  // ---- skin ----

  async countSkinProfiles(): Promise<number> {
    return this.prisma.skinProfile.count();
  }

  async countConcerns(): Promise<Array<{ id: string; count: number }>> {
    const groups = await this.prisma.questionnaireResponseConcern.groupBy({
      by: ['skinConcernId'],
      where: { response: currentResponseWhere },
      _count: { _all: true },
    });
    return groups.map((g) => ({ id: g.skinConcernId, count: g._count._all }));
  }

  async countSkinTypes(): Promise<Array<{ id: string; count: number }>> {
    const groups = await this.prisma.skinQuestionnaireResponse.groupBy({
      by: ['skinTypeId'],
      where: currentResponseWhere,
      _count: { _all: true },
    });
    // Customers who are not sure of their skin type, or skipped it, belong to no type.
    return groups.flatMap((g) => (g.skinTypeId ? [{ id: g.skinTypeId, count: g._count._all }] : []));
  }

  async countBeautyGoals(): Promise<Array<{ id: string; count: number }>> {
    const groups = await this.prisma.questionnaireResponseGoal.groupBy({
      by: ['beautyGoalId'],
      where: { response: currentResponseWhere },
      _count: { _all: true },
    });
    return groups.map((g) => ({ id: g.beautyGoalId, count: g._count._all }));
  }

  async getBeautyGoalLabels(): Promise<Array<{ id: string; code: string; name: string }>> {
    return this.prisma.beautyGoal.findMany({ select: { id: true, code: true, name: true } });
  }

  async getConcernLabels(): Promise<Array<{ id: string; code: string; name: string }>> {
    return this.prisma.skinConcern.findMany({ select: { id: true, code: true, name: true } });
  }

  async getSkinTypeLabels(): Promise<Array<{ id: string; code: string; name: string }>> {
    return this.prisma.skinType.findMany({ select: { id: true, code: true, name: true } });
  }
}
