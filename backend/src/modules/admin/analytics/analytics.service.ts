import { UserStatus } from '../../../generated/prisma/enums.js';
import { COMPLETED_ORDER_STATUSES } from '../dashboard/dashboard.repository.js';
import type { AnalyticsResponse, LocationStat } from '../admin.types.js';
import type { AnalyticsQueryInput } from '../admin.validation.js';
import type { AnalyticsRepository, DateRange, DeliveryLocationEntry, ProductSales } from './analytics.repository.js';
import { buildSalesTrend } from './analytics.trend.js';

type Label = { id: string; code: string; name: string };

export class AnalyticsService {
  constructor(private readonly analyticsRepository: AnalyticsRepository) {}

  async getAnalytics(query: AnalyticsQueryInput): Promise<AnalyticsResponse> {
    const range: DateRange = { from: query.from, to: query.to };

    const [salesSummary, productSales, customerStatistics, skinStatistics, orderTimeline, signups, locations] =
      await Promise.all([
        this.getSalesSummary(range),
        this.analyticsRepository.getProductSales(range),
        this.getCustomerStatistics(range),
        this.getSkinStatistics(),
        this.analyticsRepository.getOrderTimeline(range),
        this.analyticsRepository.getCustomerSignupDates(range),
        this.analyticsRepository.getDeliveryLocations(range),
      ]);

    return {
      range: { from: query.from ?? null, to: query.to ?? null },
      salesSummary,
      salesTrend: buildSalesTrend(range, orderTimeline, signups),
      topProducts: await this.getTopProducts(productSales, query.top),
      topCategories: await this.getTopCategories(productSales, query.top),
      customerStatistics,
      skinStatistics,
      locationStatistics: buildLocationStatistics(locations, query.top),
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

/** Customers type city and area names, so "Riyadh", " riyadh" and "RIYADH" count as one place. */
function locationKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function byOrders(a: LocationStat, b: LocationStat): number {
  return b.orders - a.orders || b.revenue - a.revenue || a.name.localeCompare(b.name);
}

/** Ranks the top cities by order count, each with its top areas. */
function buildLocationStatistics(entries: DeliveryLocationEntry[], top: number): AnalyticsResponse['locationStatistics'] {
  const completed = new Set<string>(COMPLETED_ORDER_STATUSES);
  const cities = new Map<string, LocationStat & { areas: Map<string, LocationStat> }>();
  let areaCount = 0;

  const add = (stat: LocationStat, entry: DeliveryLocationEntry) => {
    stat.orders += 1;
    if (completed.has(entry.status)) {
      stat.completedOrders += 1;
      stat.revenue = round2(stat.revenue + entry.totalAmount);
    }
  };

  for (const entry of entries) {
    const cityKey = locationKey(entry.cityName);
    let city = cities.get(cityKey);
    if (!city) {
      city = { name: entry.cityName.trim(), orders: 0, completedOrders: 0, revenue: 0, areas: new Map() };
      cities.set(cityKey, city);
    }
    const areaKey = locationKey(entry.areaName);
    let area = city.areas.get(areaKey);
    if (!area) {
      area = { name: entry.areaName.trim(), orders: 0, completedOrders: 0, revenue: 0 };
      city.areas.set(areaKey, area);
      areaCount += 1;
    }
    add(city, entry);
    add(area, entry);
  }

  return {
    totalOrders: entries.length,
    cityCount: cities.size,
    areaCount,
    cities: [...cities.values()]
      .sort(byOrders)
      .slice(0, top)
      .map(({ areas, ...city }) => ({ ...city, areas: [...areas.values()].sort(byOrders).slice(0, top) })),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
