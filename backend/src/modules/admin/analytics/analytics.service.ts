import { UserStatus } from '../../../generated/prisma/enums.js';
import type { AnalyticsResponse } from '../admin.types.js';
import type { AnalyticsQueryInput } from '../admin.validation.js';
import type { AnalyticsRepository, DateRange, ProductSales } from './analytics.repository.js';
import { buildSalesTrend } from './analytics.trend.js';

type Label = { id: string; code: string; name: string };

export class AnalyticsService {
  constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  async getAnalytics(query: AnalyticsQueryInput): Promise<AnalyticsResponse> {
    const range: DateRange = { from: query.from, to: query.to };

    const [salesSummary, productSales, customerStatistics, skinStatistics, orderTimeline, signups] = await Promise.all([
      this.getSalesSummary(range),
      this.analyticsRepository.getProductSales(range),
      this.getCustomerStatistics(range),
      this.getSkinStatistics(),
      this.analyticsRepository.getOrderTimeline(range),
      this.analyticsRepository.getCustomerSignupDates(range),
    ]);

    return {
      range: { from: query.from ?? null, to: query.to ?? null },
      salesSummary,
      salesTrend: buildSalesTrend(range, orderTimeline, signups),
      topProducts: await this.getTopProducts(productSales, query.top),
      topCategories: await this.getTopCategories(productSales, query.top),
      customerStatistics,
      skinStatistics,
    };
  }

  private async getSalesSummary(range: DateRange): Promise<AnalyticsResponse['salesSummary']> {
    const [totals, byStatus, itemsSold] = await Promise.all([
      this.analyticsRepository.getCompletedOrderTotals(range),
      this.analyticsRepository.countOrdersByStatus(range),
      this.analyticsRepository.countItemsSold(range),
    ]);

    return {
      totalOrders: byStatus.reduce((sum, s) => sum + s.count, 0),
      completedOrders: totals.count,
      revenue: totals.revenue,
      averageOrderValue: totals.count > 0 ? round2(totals.revenue / totals.count) : 0,
      itemsSold,
      ordersByStatus: Object.fromEntries(byStatus.map((s) => [s.status, s.count])),
    };
  }

  private async getTopProducts(sales: ProductSales[], top: number): Promise<AnalyticsResponse['topProducts']> {
    const best = sales.slice(0, top);
    const names = await this.analyticsRepository.getProductNames(best.map((s) => s.productId));
    return best.map((s) => ({
      productId: s.productId,
      name: names.get(s.productId) ?? 'Unknown product',
      quantitySold: s.quantity,
      revenue: round2(s.revenue),
    }));
  }

  /** A product in several categories counts towards each of them. */
  private async getTopCategories(sales: ProductSales[], top: number): Promise<AnalyticsResponse['topCategories']> {
    const links = await this.analyticsRepository.getProductCategoryLinks(sales.map((s) => s.productId));
    const salesByProduct = new Map(sales.map((s) => [s.productId, s]));
    const totals = new Map<string, AnalyticsResponse['topCategories'][number]>();

    for (const link of links) {
      const productSales = salesByProduct.get(link.productId);
      if (!productSales) continue;
      const entry = totals.get(link.category.id) ?? {
        categoryId: link.category.id,
        name: link.category.name,
        quantitySold: 0,
        revenue: 0,
      };
      entry.quantitySold += productSales.quantity;
      entry.revenue = round2(entry.revenue + productSales.revenue);
      totals.set(link.category.id, entry);
    }

    return [...totals.values()]
      .sort((a, b) => b.quantitySold - a.quantitySold || b.revenue - a.revenue)
      .slice(0, top);
  }

  private async getCustomerStatistics(range: DateRange): Promise<AnalyticsResponse['customerStatistics']> {
    const [byStatus, newCustomers, ordersPerCustomer] = await Promise.all([
      this.analyticsRepository.countCustomersByStatus(),
      this.analyticsRepository.countNewCustomers(range),
      this.analyticsRepository.getOrdersPerCustomer(range),
    ]);

    const countFor = (status: UserStatus) => byStatus.find((s) => s.status === status)?.count ?? 0;

    return {
      totalCustomers: byStatus.reduce((sum, s) => sum + s.count, 0),
      activeCustomers: countFor(UserStatus.ACTIVE),
      suspendedCustomers: countFor(UserStatus.SUSPENDED),
      newCustomers,
      customersWithOrders: ordersPerCustomer.length,
      repeatCustomers: ordersPerCustomer.filter((count) => count >= 2).length,
    };
  }

  private async getSkinStatistics(): Promise<AnalyticsResponse['skinStatistics']> {
    const [profiles, concerns, skinTypes, goals, concernLabels, skinTypeLabels, goalLabels] = await Promise.all([
      this.analyticsRepository.countSkinProfiles(),
      this.analyticsRepository.countConcerns(),
      this.analyticsRepository.countSkinTypes(),
      this.analyticsRepository.countBeautyGoals(),
      this.analyticsRepository.getConcernLabels(),
      this.analyticsRepository.getSkinTypeLabels(),
      this.analyticsRepository.getBeautyGoalLabels(),
    ]);

    return {
      profiles,
      concerns: withLabels(concerns, concernLabels),
      skinTypes: withLabels(skinTypes, skinTypeLabels),
      beautyGoals: withLabels(goals, goalLabels),
    };
  }
}

function withLabels(counts: Array<{ id: string; count: number }>, labels: Label[]) {
  const byId = new Map(labels.map((l) => [l.id, l]));
  return counts
    .flatMap((c) => {
      const label = byId.get(c.id);
      return label ? [{ ...label, count: c.count }] : [];
    })
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
