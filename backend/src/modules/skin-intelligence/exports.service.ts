import type { Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { CSV_START, csvLine, type CsvValue } from '../../common/utils/csv.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import type { PrismaClient } from '../../database/prisma.js';
import { productListWhere } from '../admin/products/products.repository.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import type { IntelligenceAnalyticsService } from './analytics.service.js';
import { dayOf, periodOf } from './periods.js';
import type { CatalogueExportQuery, ProductPerformanceQuery, RangeQuery } from './skin-intelligence.validation.js';

export const MAX_EXPORT_PRODUCTS = 10_000;
const PAGE = 500;
/** Exports read a lot; one server makes only this many at the same time. */
const MAX_AT_ONCE = 2;

/**
 * CSV files with the same numbers and filters as the screens. Never a customer, an answer or an ID of either. Dates are UTC
 * days (2027-01-31) or ISO 8601 moments.
 */
export class IntelligenceExportService {
  private running = 0;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly intelligence: Pick<ProductIntelligenceService, 'loadRoutineIntelligence'>,
    private readonly analytics: IntelligenceAnalyticsService,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async catalogue(filters: CatalogueExportQuery, res: Response, audit: AuditActorContext): Promise<void> {
    const where = productListWhere({ ...filters, intelligence: filters });
    const total = await this.prisma.product.count({ where });
    if (total > MAX_EXPORT_PRODUCTS) throw AppError.unprocessableEntity(`An export holds at most ${MAX_EXPORT_PRODUCTS} products. Narrow the filters.`, { reason: 'EXPORT_TOO_LARGE', limit: MAX_EXPORT_PRODUCTS, total });
    await this.send(res, 'skin-catalogue', audit, { filters: { ...filters }, rows: total }, async (write) => {
      write(['product_id', 'sku', 'name_en', 'name_ar', 'brand', 'product_status', 'classification', 'routine_step', 'review_status', 'approval_withdrawn_by', 'missing_information', 'routine_completeness_percent',
        'recommendation_completeness_percent', 'usable_in_routines', 'not_in_routines_because', 'recommendations_allowed', 'reviewed_at_utc', 'updated_at_utc']);
      let after: string | undefined;
      for (;;) {
        const products = await this.prisma.product.findMany({
          where: { AND: [where, ...(after ? [{ id: { gt: after } }] : [])] }, orderBy: { id: 'asc' }, take: PAGE,
          select: {
            id: true, sku: true, name: true, nameEn: true, nameAr: true, status: true, brand: { select: { name: true } },
            intelligence: { select: { approvalWithdrawnBy: true, missingFields: true, routineCompleteness: true, recommendationCompleteness: true, reviewStatus: true, reviewedAt: true, updatedAt: true, recommendationEnabled: true, careClass: true } },
          },
        });
        const { products: checked } = await this.intelligence.loadRoutineIntelligence(products.map((product) => product.id));
        for (const { id, intelligence: data, ...product } of products) {
          const { reasons = [], step = null } = checked.get(id) ?? {};
          write([id, product.sku, product.nameEn ?? product.name, product.nameAr, product.brand?.name, product.status, data?.careClass ?? 'UNCLASSIFIED', step?.code, data?.reviewStatus ?? 'DRAFT', data?.approvalWithdrawnBy,
            data ? data.missingFields.split(',').filter(Boolean).join(' ') : 'NOT_STARTED', data?.routineCompleteness, data?.recommendationCompleteness ?? 0, reasons.length === 0, reasons.join(' '),
            product.status === 'ACTIVE' && (data?.recommendationEnabled ?? true), data?.reviewedAt, data?.updatedAt]);
        }
        after = products.at(-1)?.id;
        if (products.length < PAGE) return;
      }
    });
  }

  async recommendations(query: RangeQuery, res: Response, audit: AuditActorContext): Promise<void> {
    const { from, to } = periodOf(query, this.now());
    // At most a year of eleven sections and four audiences.
    const rows = await this.prisma.recommendationSectionDaily.findMany({ where: { day: { gte: new Date(from), lte: new Date(to) } }, orderBy: [{ day: 'asc' }, { section: 'asc' }, { audience: 'asc' }] });
    await this.send(res, 'recommendation-use', audit, { filters: { from, to }, rows: rows.length }, async (write) => {
      write(['day_utc', 'section', 'audience', 'section_views', 'views_with_a_click', 'product_impressions', 'product_clicks', 'cart_additions_after_click', 'orders_after_click', 'order_lines_after_click', 'units_after_click', 'value_after_click', 'currency']);
      for (const row of rows) {
        write([dayOf(row.day), row.section, row.audience, row.views, row.clickedViews, row.productImpressions, row.clicks, row.cartAdds, row.orders, row.items, row.units, Number(row.revenue), STORE_CURRENCY]);
      }
    });
  }

  async recommendedProducts(query: ProductPerformanceQuery, res: Response, audit: AuditActorContext): Promise<void> {
    const { period, items, pagination } = await this.analytics.products({ ...query, page: 1, limit: MAX_EXPORT_PRODUCTS });
    await this.send(res, 'recommended-products', audit, { filters: { from: period.from, to: period.to, section: query.section ?? null }, rows: items.length, total: pagination.total }, async (write) => {
      write(['product_id', 'sku', 'name_en', 'name_ar', 'impressions', 'clicks', 'click_rate', 'cart_additions_after_click', 'orders_after_click']);
      for (const { product, ...row } of items) write([product.id, product.sku, product.nameEn ?? product.name, product.nameAr, row.impressions, row.clicks, row.clickRate, row.cartAdds, row.purchases]);
    });
  }

  async routines(query: RangeQuery, res: Response, audit: AuditActorContext): Promise<void> {
    const { period, requests, saved, series, cart, reminders, current } = await this.analytics.routines(query);
    await this.send(res, 'routine-use', audit, { filters: { from: period.from, to: period.to } }, async (write) => {
      write(['part', 'metric', 'detail', 'value', 'from_utc', 'to_utc']);
      const put = (part: string, metric: string, detail: string | null, value: number | null, from = period.from, to = period.to) => write([part, metric, detail, value, from, to]);
      for (const { outcome, count } of requests.outcomes) put('requests', 'outcome', outcome, count);
      put('requests', 'repeated', null, requests.repeated);
      // Empty: fewer than ten.
      for (const { reason, count } of requests.blockedBy) put('requests', 'blocked_by', reason, count);
      for (const field of ['total', 'customers', 'made', 'regenerated', 'replacements', 'complete', 'partial', 'basic', 'full'] as const) put('saved', field, null, saved[field]);
      for (const row of saved.periods) for (const field of ['routines', 'withProducts', 'requiredSteps', 'filledSteps'] as const) put('saved', field, row.period, row[field]);
      put('cart', 'products_added', null, cart.productsAdded);
      for (const { outcome, count } of reminders.outcomes) put('reminders', 'outcome', outcome, count);
      for (const point of series) for (const field of ['made', 'replacements'] as const) put(`by_${period.interval}`, field, null, point[field], point.start, point.start);
      const today = dayOf(this.now());
      for (const field of ['active', 'withReminders', 'stale'] as const) put('now', field, null, current[field], today, today);
      for (const { reason, count } of current.staleBecause) put('now', 'stale_because', reason, count, today, today);
    });
  }

  private async send(res: Response, name: string, audit: AuditActorContext, about: Record<string, unknown>, fill: (write: (values: readonly CsvValue[]) => void) => Promise<void>): Promise<void> {
    if (this.running >= MAX_AT_ONCE) throw AppError.tooManyRequests('Other exports are being made. Try again in a moment.', { reason: 'EXPORT_BUSY' });
    this.running += 1;
    try {
      const lines: string[] = [CSV_START];
      // Complete before it is sent, so a failure is an error message and never half a file. The size is limited above.
      await fill((values) => lines.push(csvLine(values)));
      await this.audit.log({ ...audit, action: 'INTELLIGENCE_REPORT_EXPORTED', module: 'ANALYTICS', entityType: 'Report', entityId: name, oldValue: null, newValue: JSON.parse(JSON.stringify(about)) });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}-${dayOf(this.now())}.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(lines.join(''));
    } finally {
      this.running -= 1;
    }
  }
}
