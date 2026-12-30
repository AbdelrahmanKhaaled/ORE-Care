import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ClaimLostError, JobType, type JobContext, type JobQueue } from '../jobs/job-queue.js';
import { keptPurchases } from './purchase-evidence.js';
import { METRICS_WINDOW_DAYS, type RecommendationConfig, type RecommendationSettingsService } from './recommendation-settings.js';

const DAY = 24 * 60 * 60_000;
export const REFRESH_EVERY_MS = 6 * 60 * 60_000;
/** After a failure the totals of the last good run stay in use until the next attempt. */
const RETRY_AFTER_MS = 30 * 60_000;
const REFRESH_KEY = 'recommendation-refresh';

/** An order counts for a click on the same product in the seven days before it. The last click counts. */
export const PURCHASE_ATTRIBUTION_DAYS = 7;
const COPURCHASE_LOOKBACK_DAYS = 365;
/** Bigger orders are wholesale or a complete restock; they would connect everything with everything. */
const MAX_ORDER_PRODUCTS = 30;
/** Two product numbers make one exact number: 2^26 products are more than any shop has. */
const MAX_PRODUCTS = 2 ** 26;
const MAX_RELATED = 20;
/** Ratings pull towards this many average ratings, so a single five-star review does not make a product popular. */
const RATING_PRIOR = { mean: 3.5, weight: 5 };
/**
 * Clicks are looked up by customer. Left to itself, MySQL sometimes goes by product, and a best seller has thousands of
 * events: the same calculation then takes 25 seconds instead of one, depending on its last statistics.
 */
const CLICKS_OF_CUSTOMER = Prisma.sql`recommendation_events e FORCE INDEX (idx_recommendation_events_user)`;
const CHUNK = 500;
/** Orders read at once. */
const PAGE = 5_000;
/** Without a finished run for this long something is wrong: two runs were missed. */
export const STALE_AFTER_MS = 2 * REFRESH_EVERY_MS + RETRY_AFTER_MS;
/** No single read may load the shop's database for longer; the run then fails, says so and is tried again later. */
const LIMIT = Prisma.raw('/*+ MAX_EXECUTION_TIME(120000) */');

type Rows = Array<Record<string, unknown>>;
type Claim = Pick<JobContext, 'renewClaim' | 'holdClaim'>;
/** Run on its own, in tests and measurements: nobody else can take it over. */
const UNCLAIMED: Claim = { renewClaim: async () => undefined, holdClaim: async () => undefined };

type Step = 'salesCounter' | 'popularity' | 'boughtTogether' | 'metrics' | 'sections' | 'retention';
/** Kept with the job: how the last finished run went, and how many have failed since. */
export interface RefreshReport {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** Milliseconds per step. */
  steps: Partial<Record<Step, number>>;
  failuresSince: number;
  lastFailureAt: string | null;
}

/**
 * Totals that are too expensive to calculate for every request: popularity, products bought together, how sections are used,
 * and the sales counter of each product. Everything is calculated from the source again, so a run that is repeated, or that
 * follows an interrupted one, gives the same result. Reading never locks orders; writing is done in small steps.
 */
export class RecommendationRefreshService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly settings: Pick<RecommendationSettingsService, 'getConfig'>,
    private readonly jobs: JobQueue,
    private readonly now: () => Date = () => new Date(),
  ) {
    jobs.register(JobType.RECOMMENDATION_REFRESH, async (job, context) => {
      try {
        const report = await this.refresh(context);
        return { kind: 'reschedule', runAt: new Date(context.now.getTime() + REFRESH_EVERY_MS), repeats: true, result: { ...report } };
      } catch (error) {
        // The other worker reports. This attempt is no longer allowed to write anything.
        if (error instanceof ClaimLostError) throw error;
        const note = error instanceof Error ? error.message : 'Unknown error';
        logger.error('The recommendation totals could not be refreshed', error);
        const last = reportOf(job.result);
        // Never dead: it is the only row that keeps the totals up to date.
        return {
          kind: 'reschedule', runAt: new Date(context.now.getTime() + RETRY_AFTER_MS), note, repeats: true,
          result: { ...last, failuresSince: (last?.failuresSince ?? 0) + 1, lastFailureAt: context.now.toISOString() },
        };
      }
    });
  }

  /** Called when a server starts. The row exists once, however many servers there are. */
  async ensureScheduled(): Promise<void> {
    try {
      await this.jobs.enqueue(JobType.RECOMMENDATION_REFRESH, REFRESH_KEY, {});
    } catch (error) {
      // Another server created it at the same moment.
      if ((error as { code?: unknown }).code !== 'P2002') throw error;
    }
  }

  async status() {
    const [job, stats, pairs] = await Promise.all([
      this.prisma.backgroundJob.findUnique({ where: { dedupeKey: REFRESH_KEY }, select: { status: true, runAt: true, lastError: true, lockedUntil: true, result: true } }),
      this.prisma.productRecommendationStats.aggregate({ _count: true, _max: { computedAt: true } }),
      this.prisma.productCopurchase.count(),
    ]);
    const report = reportOf(job?.result);
    const lastRefreshAt = report?.finishedAt ? new Date(report.finishedAt) : stats._max.computedAt;
    const now = this.now().getTime();
    const processing = job?.status === 'PROCESSING';
    return {
      lastRefreshAt,
      /** Nothing was finished for longer than two runs should take. */
      stale: lastRefreshAt === null || now - lastRefreshAt.getTime() > STALE_AFTER_MS,
      durationMs: report?.durationMs ?? null,
      steps: report?.steps ?? null,
      failuresSince: report?.failuresSince ?? 0,
      lastFailureAt: report?.lastFailureAt ?? null,
      running: processing,
      /** It was started, but the server that ran it is gone. The next one takes it over by itself. */
      interrupted: processing && job.lockedUntil !== null && job.lockedUntil.getTime() < now,
      nextRunAt: job?.status === 'PENDING' ? job.runAt : null,
      lastError: job?.lastError ?? null,
      productsWithTotals: stats._count,
      boughtTogetherPairs: pairs,
    };
  }

  /** Brings the next run forward. Refused while one is running. */
  async runSoon(): Promise<{ message: string }> {
    await this.ensureScheduled();
    const moved = await this.prisma.backgroundJob.updateMany({ where: { dedupeKey: REFRESH_KEY, status: { not: 'PROCESSING' } }, data: { status: 'PENDING', runAt: this.now(), attempts: 0 } });
    if (moved.count === 0) {
      // A run whose server is gone may be taken over at once. The queue makes sure that only one worker gets it.
      const abandoned = await this.prisma.backgroundJob.count({ where: { dedupeKey: REFRESH_KEY, status: 'PROCESSING', lockedUntil: { lt: this.now() } } });
      if (abandoned === 0) throw AppError.conflict('The totals are being refreshed right now.', { reason: 'ALREADY_RUNNING' });
    }
    this.jobs.kick(REFRESH_KEY);
    return { message: 'The totals will be refreshed shortly' };
  }

  /** Each kind of total appears as a whole: readers see the previous numbers until the new ones are complete. */
  async refresh(claim: Claim = UNCLAIMED): Promise<RefreshReport> {
    const config = await this.settings.getConfig();
    const startedAt = this.now();
    const steps: RefreshReport['steps'] = {};
    const step = async (name: Step, work: () => Promise<void>) => {
      await claim.renewClaim();
      const at = performance.now();
      await work();
      steps[name] = Math.round(performance.now() - at);
    };
    const at = performance.now();
    await step('salesCounter', () => this.refreshSalesCounter());
    await step('popularity', () => this.refreshPopularity(config, startedAt, claim));
    await step('boughtTogether', () => this.refreshBoughtTogether(startedAt, claim));
    await step('metrics', () => this.refreshMetrics(startedAt, claim));
    await step('sections', () => this.refreshSections(startedAt, claim));
    if (config.retention.deleteExpired) await step('retention', () => this.deleteExpired(new Date(startedAt.getTime() - config.retention.days * DAY), claim));
    return { startedAt: startedAt.toISOString(), finishedAt: this.now().toISOString(), durationMs: Math.round(performance.now() - at), steps, failuresSince: 0, lastFailureAt: null };
  }

  /** `products.purchase_count`: all units ever bought and kept. Only products whose number changed are written. */
  private async refreshSalesCounter(): Promise<void> {
    const [sold, stored] = await Promise.all([
      this.prisma.$queryRaw<Rows>(Prisma.sql`SELECT ${LIMIT} k.product_id AS id, SUM(k.units) AS units FROM (${keptPurchases()}) k GROUP BY k.product_id`),
      this.prisma.product.findMany({ where: { purchaseCount: { not: 0 } }, select: { id: true, purchaseCount: true } }),
    ]);
    const before = new Map(stored.map((row) => [row.id, row.purchaseCount]));
    const after = new Map(sold.map((row) => [String(row.id), Number(row.units)]));
    const changed = [...new Set([...before.keys(), ...after.keys()])].filter((id) => (before.get(id) ?? 0) !== (after.get(id) ?? 0)).sort();
    for (const ids of chunks(changed)) {
      const cases = Prisma.join(ids.map((id) => Prisma.sql`WHEN ${id} THEN ${after.get(id) ?? 0}`), ' ');
      // Raw, so that `updated_at` stays: the product itself did not change.
      await this.prisma.$executeRaw(Prisma.sql`UPDATE products SET purchase_count = CASE id ${cases} ELSE purchase_count END WHERE id IN (${Prisma.join(ids)})`);
    }
  }

  /**
   * 70 % how many completed orders in the window kept the product (each further order adds less), 30 % its rating. Orders
   * are counted, not units, so one customer buying fifty does not make a product popular.
   */
  private async refreshPopularity(config: RecommendationConfig, startedAt: Date, claim: Claim = UNCLAIMED): Promise<void> {
    const since = new Date(startedAt.getTime() - config.popularityWindowDays * DAY);
    const rows = await this.prisma.$queryRaw<Rows>(Prisma.sql`
      SELECT ${LIMIT} p.id, COALESCE(s.orders, 0) AS orders, p.rating_avg, p.rating_count
      FROM products p LEFT JOIN (
        SELECT k.product_id, COUNT(DISTINCT k.order_id) AS orders FROM (${keptPurchases(Prisma.sql`AND COALESCE(o.completed_at, o.placed_at) >= ${since}`)}) k GROUP BY k.product_id
      ) s ON s.product_id = p.id
      WHERE p.deleted_at IS NULL AND (s.orders > 0 OR p.rating_count > 0)`);
    const most = Math.max(1, ...rows.map((row) => Number(row.orders)));
    const stored = new Map((await this.prisma.productRecommendationStats.findMany({ select: { productId: true, orderCount: true, popularityScore: true } })).map((row) => [row.productId, row]));
    const fresh = rows.map((row) => ({ id: String(row.id), orders: Number(row.orders), score: popularityScore(Number(row.orders), most, Number(row.rating_avg), Number(row.rating_count)) }));
    const changed = fresh.filter(({ id, orders, score }) => {
      const before = stored.get(id);
      stored.delete(id);
      return before?.orderCount !== orders || Number(before.popularityScore) !== score;
    });
    await this.publish(claim, async (tx) => {
      for (const part of chunks(changed)) {
        const values = part.map(({ id, orders, score }) => Prisma.sql`(${id}, ${orders}, ${score}, ${startedAt})`);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO product_recommendation_stats (product_id, order_count, popularity_score, computed_at) VALUES ${Prisma.join(values)} AS fresh
          ON DUPLICATE KEY UPDATE order_count = fresh.order_count, popularity_score = fresh.popularity_score, computed_at = fresh.computed_at`);
      }
      for (const ids of chunks([...stored.keys()])) await tx.productRecommendationStats.deleteMany({ where: { productId: { in: ids } } });
    });
  }

  /**
   * Read order by order in ranges of the primary key and counted here. The same count as one SQL statement joins the lines
   * with themselves without an index, which takes the database anything from seconds to minutes.
   */
  private async refreshBoughtTogether(startedAt: Date, claim: Claim = UNCLAIMED): Promise<void> {
    const since = new Date(startedAt.getTime() - COPURCHASE_LOOKBACK_DAYS * DAY);
    const counter = new PairCounter();
    let after = '';
    for (;;) {
      await claim.renewClaim();
      const page = await this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${LIMIT} o.id FROM orders o WHERE o.id > ${after} AND o.status IN ('DELIVERED', 'PICKED_UP') AND COALESCE(o.completed_at, o.placed_at) >= ${since} ORDER BY o.id LIMIT ${PAGE}`);
      if (page.length === 0) break;
      const last = String(page.at(-1)!.id);
      const lines = await this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${LIMIT} k.order_id, k.user_id, k.product_id FROM (${keptPurchases(Prisma.sql`AND o.id > ${after} AND o.id <= ${last} AND COALESCE(o.completed_at, o.placed_at) >= ${since}`)}) k`);
      const orders = new Map<string, { userId: string; productIds: Set<string> }>();
      for (const line of lines) {
        const orderId = String(line.order_id);
        const order = orders.get(orderId) ?? { userId: String(line.user_id), productIds: new Set() };
        order.productIds.add(String(line.product_id));
        orders.set(orderId, order);
      }
      for (const { userId, productIds } of orders.values()) if (productIds.size <= MAX_ORDER_PRODUCTS) counter.add(userId, [...productIds]);
      after = last;
      if (page.length < PAGE) break;
    }
    const key = (productId: string, relatedId: string) => `${productId}|${relatedId}`;
    const stored = new Map((await this.prisma.productCopurchase.findMany({ omit: { computedAt: true } })).map((row) => [key(row.productId, row.relatedProductId), row]));
    const changed = counter.result().filter((row) => {
      const id = key(row.productId, row.relatedId);
      const before = stored.get(id);
      stored.delete(id);
      return before?.orderCount !== row.orders || before.customerCount !== row.customers || Number(before.confidence) !== round(row.confidence, 5) || Number(before.lift) !== round(row.lift, 4);
    });
    await this.publish(claim, async (tx) => {
      for (const part of chunks(changed)) {
        const values = part.map((row) => Prisma.sql`(${row.productId}, ${row.relatedId}, ${row.orders}, ${row.customers}, ${round(row.confidence, 5)}, ${round(row.lift, 4)}, ${startedAt})`);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO product_copurchases (product_id, related_product_id, order_count, customer_count, confidence, lift, computed_at) VALUES ${Prisma.join(values)} AS fresh
          ON DUPLICATE KEY UPDATE order_count = fresh.order_count, customer_count = fresh.customer_count, confidence = fresh.confidence, lift = fresh.lift, computed_at = fresh.computed_at`);
      }
      for (const part of chunks([...stored.values()])) {
        await tx.$executeRaw(Prisma.sql`DELETE FROM product_copurchases WHERE (product_id, related_product_id) IN (${Prisma.join(part.map((row) => Prisma.sql`(${row.productId}, ${row.relatedProductId})`))})`);
      }
    });
  }

  /**
   * Seen, clicked, added and bought per day (UTC), section and product. Additions and purchases follow a click of the same
   * customer; they do not prove that the recommendation was the reason. Older days are finished and stay as they are. One day at a time:
   * impressions are by far the most rows, and a day whose numbers did not change is not written.
   */
  private async refreshMetrics(startedAt: Date, claim: Claim = UNCLAIMED): Promise<void> {
    const firstDay = firstDayOf(startedAt);
    const day = Prisma.sql`DATE_FORMAT(e.occurred_at, '%Y-%m-%d')`;
    const actions = new Map<string, Map<string, MetricRow>>();
    const add = (rows: Rows, field: Metric, totals: (day: string) => Map<string, MetricRow>) => {
      for (const row of rows) {
        const [section, productId] = [String(row.section), String(row.product_id)];
        const list = totals(String(row.day));
        const total = list.get(`${section}|${productId}`) ?? { section, productId, impressions: 0, clicks: 0, cartAdds: 0, purchases: 0 };
        total[field] += Number(row.total);
        list.set(`${section}|${productId}`, total);
      }
    };
    const ofDay = (date: string) => {
      const list = actions.get(date) ?? new Map<string, MetricRow>();
      actions.set(date, list);
      return list;
    };
    for (const [type, field] of [['CLICK', 'clicks'], ['CART_ADD', 'cartAdds']] as const) {
      add(await this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${LIMIT} ${day} AS day, e.section, e.product_id, COUNT(*) AS total FROM recommendation_events e
        WHERE e.type = ${type} AND e.occurred_at >= ${firstDay} AND e.section IS NOT NULL GROUP BY day, e.section, e.product_id`), field, ofDay);
    }
    // Counted on the day of the click. The order may be completed weeks later; until then it is not a purchase.
    add(await this.prisma.$queryRaw<Rows>(Prisma.sql`
      SELECT ${LIMIT} c.day, c.section, c.product_id, COUNT(DISTINCT c.order_id) AS total FROM (
        SELECT ${day} AS day, e.section, e.product_id, k.order_id, e.occurred_at,
          ROW_NUMBER() OVER (PARTITION BY k.order_id, e.product_id ORDER BY e.occurred_at DESC, e.id DESC) AS position
        FROM (${keptPurchases(Prisma.sql`AND o.placed_at >= ${firstDay}`)}) k STRAIGHT_JOIN ${CLICKS_OF_CUSTOMER} ON k.user_id = e.user_id AND k.product_id = e.product_id
        WHERE e.type = 'CLICK' AND e.section IS NOT NULL AND e.occurred_at >= ${firstDay}
          AND e.occurred_at <= k.placed_at AND e.occurred_at >= k.placed_at - INTERVAL ${PURCHASE_ATTRIBUTION_DAYS} DAY
      ) c WHERE c.position = 1 GROUP BY c.day, c.section, c.product_id`), 'purchases', ofDay);

    for (let offset = 0; offset < METRICS_WINDOW_DAYS; offset += 1) {
      await claim.renewClaim();
      const from = new Date(firstDay.getTime() + offset * DAY);
      const totals = ofDay(from.toISOString().slice(0, 10));
      add(await this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${LIMIT} s.* FROM (
          SELECT ${day} AS day, e.section, shown.id AS product_id, COUNT(*) AS total
          FROM recommendation_events e JOIN JSON_TABLE(e.product_ids, '$[*]' COLUMNS (id CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PATH '$')) shown
          WHERE e.type = 'IMPRESSION' AND e.occurred_at >= ${from} AND e.occurred_at < ${new Date(from.getTime() + DAY)} GROUP BY day, e.section, shown.id
        ) s JOIN products p ON p.id = s.product_id`), 'impressions', () => totals);
      await this.publishDay(from, totals, claim);
      totals.clear();
    }
  }

  private async publishDay(day: Date, totals: Map<string, MetricRow>, claim: Claim): Promise<void> {
    const stored = new Map((await this.prisma.recommendationMetricDaily.findMany({ where: { day }, omit: { day: true } })).map((row) => [`${row.section}|${row.productId}`, row]));
    const changed = [...totals].flatMap(([key, row]) => {
      const before = stored.get(key);
      stored.delete(key);
      return before && METRICS.every((field) => before[field] === row[field]) ? [] : [row];
    });
    const gone = [...stored.values()];
    if (changed.length + gone.length === 0) return;
    await this.publish(claim, async (tx) => {
      for (const part of chunks(changed)) {
        const values = part.map((row) => Prisma.sql`(${day}, ${row.section}, ${row.productId}, ${row.impressions}, ${row.clicks}, ${row.cartAdds}, ${row.purchases})`);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO recommendation_metrics_daily (day, section, product_id, impressions, clicks, cart_adds, purchases) VALUES ${Prisma.join(values)} AS fresh
          ON DUPLICATE KEY UPDATE impressions = fresh.impressions, clicks = fresh.clicks, cart_adds = fresh.cart_adds, purchases = fresh.purchases`);
      }
      for (const part of chunks(gone)) await tx.recommendationMetricDaily.deleteMany({ where: { day, OR: bySection(part) } });
    });
  }

  /**
   * Use of the sections per day (UTC), separately for personal and general answers. Unlike the totals per product, a seen
   * section counts once however many products it had, and an order counts once per section and once in the row ALL. Orders
   * belong to the day they were placed on, so the days of a period can be added up without counting an order twice.
   */
  private async refreshSections(startedAt: Date, claim: Claim = UNCLAIMED): Promise<void> {
    const firstDay = firstDayOf(startedAt);
    const audience = Prisma.sql`CASE e.personal WHEN 1 THEN 'PERSONAL' WHEN 0 THEN 'GENERAL' ELSE 'UNKNOWN' END`;
    const totals = new Map<string, SectionRow>();
    const row = (day: string, section: string, who: string) => {
      const key = `${day}|${section}|${who}`;
      const known = totals.get(key) ?? { day, section, audience: who, views: 0, clickedViews: 0, clicks: 0, productImpressions: 0, cartAdds: 0, orders: 0, items: 0, units: 0, revenue: 0 };
      totals.set(key, known);
      return known;
    };
    for (let offset = 0; offset < METRICS_WINDOW_DAYS; offset += 1) {
      await claim.renewClaim();
      const from = new Date(firstDay.getTime() + offset * DAY);
      const day = from.toISOString().slice(0, 10);
      const used = await this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${LIMIT} e.section, ${audience} AS audience, SUM(e.type = 'IMPRESSION') AS views, COUNT(DISTINCT CASE WHEN e.type = 'CLICK' THEN e.context_id END) AS clicked_views,
          SUM(e.type = 'CLICK') AS clicks, SUM(CASE WHEN e.type = 'IMPRESSION' THEN JSON_LENGTH(e.product_ids) ELSE 0 END) AS shown, SUM(e.type = 'CART_ADD') AS cart_adds
        FROM recommendation_events e
        WHERE e.type IN ('IMPRESSION', 'CLICK', 'CART_ADD') AND e.section IS NOT NULL AND e.occurred_at >= ${from} AND e.occurred_at < ${new Date(from.getTime() + DAY)}
        GROUP BY e.section, audience`);
      for (const entry of used) {
        for (const section of [String(entry.section), 'ALL']) for (const who of [String(entry.audience), 'ALL']) {
          const total = row(day, section, who);
          total.views += Number(entry.views);
          total.clickedViews += Number(entry.clicked_views);
          total.clicks += Number(entry.clicks);
          total.productImpressions += Number(entry.shown);
          total.cartAdds += Number(entry.cart_adds);
        }
      }
    }
    // Each kept order line belongs to the last click before it, so to one section only.
    const sums = Prisma.sql`COUNT(DISTINCT order_id) AS orders, COUNT(*) AS items, SUM(units) AS units, SUM(amount) AS amount FROM attributed GROUP BY day`;
    const orders = await this.prisma.$queryRaw<Rows>(Prisma.sql`
      WITH bought AS (
        SELECT k.order_id, k.user_id, k.product_id, k.placed_at, SUM(k.units) AS units, SUM(k.units * k.unit_price) AS amount
        FROM (${keptPurchases(Prisma.sql`AND o.placed_at >= ${firstDay}`)}) k GROUP BY k.order_id, k.user_id, k.product_id, k.placed_at
      ), clicked AS (
        SELECT DATE_FORMAT(b.placed_at, '%Y-%m-%d') AS day, e.section, ${audience} AS audience, b.order_id, b.units, b.amount,
          ROW_NUMBER() OVER (PARTITION BY b.order_id, b.product_id ORDER BY e.occurred_at DESC, e.id DESC) AS position
        FROM bought b STRAIGHT_JOIN ${CLICKS_OF_CUSTOMER} ON e.user_id = b.user_id AND e.type = 'CLICK' AND e.product_id = b.product_id AND e.section IS NOT NULL
          AND e.occurred_at <= b.placed_at AND e.occurred_at >= b.placed_at - INTERVAL ${PURCHASE_ATTRIBUTION_DAYS} DAY
      ), attributed AS (SELECT * FROM clicked WHERE position = 1)
      SELECT day, section, audience, ${sums}, section, audience
      UNION ALL SELECT day, section, 'ALL', ${sums}, section
      UNION ALL SELECT day, 'ALL', audience, ${sums}, audience
      UNION ALL SELECT day, 'ALL', 'ALL', ${sums}`);
    for (const entry of orders) {
      Object.assign(row(String(entry.day), String(entry.section), String(entry.audience)), {
        orders: Number(entry.orders), items: Number(entry.items), units: Number(entry.units), revenue: round(Number(entry.amount), 2),
      });
    }

    const id = (value: Pick<SectionRow, 'day' | 'section' | 'audience'>) => `${value.day}|${value.section}|${value.audience}`;
    const stored = new Map((await this.prisma.recommendationSectionDaily.findMany({ where: { day: { gte: firstDay } }, omit: { computedAt: true } }))
      .map((before) => ({ ...before, day: before.day.toISOString().slice(0, 10), revenue: Number(before.revenue) })).map((before): [string, SectionRow] => [id(before), before]));
    const changed = [...totals.values()].filter((fresh) => {
      const before = stored.get(id(fresh));
      stored.delete(id(fresh));
      return !before || SECTION_METRICS.some((field) => before[field] !== fresh[field]);
    });
    await this.publish(claim, async (tx) => {
      for (const part of chunks(changed)) {
        const values = part.map((r) => Prisma.sql`(${r.day}, ${r.section}, ${r.audience}, ${r.views}, ${r.clickedViews}, ${r.clicks}, ${r.productImpressions}, ${r.cartAdds}, ${r.orders}, ${r.items}, ${r.units}, ${r.revenue}, ${startedAt})`);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO recommendation_sections_daily (day, section, audience, views, clicked_views, clicks, product_impressions, cart_adds, orders, items, units, revenue, computed_at) VALUES ${Prisma.join(values)} AS fresh
          ON DUPLICATE KEY UPDATE views = fresh.views, clicked_views = fresh.clicked_views, clicks = fresh.clicks, product_impressions = fresh.product_impressions, cart_adds = fresh.cart_adds,
            orders = fresh.orders, items = fresh.items, units = fresh.units, revenue = fresh.revenue, computed_at = fresh.computed_at`);
      }
      for (const part of chunks([...stored.values()])) {
        await tx.$executeRaw(Prisma.sql`DELETE FROM recommendation_sections_daily WHERE (day, section, audience) IN (${Prisma.join(part.map((r) => Prisma.sql`(${r.day}, ${r.section}, ${r.audience})`))})`);
      }
    });
  }

  private async publish(claim: Claim, write: (tx: Prisma.TransactionClient) => Promise<void>): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await claim.holdClaim(tx);
      await write(tx);
    }, { timeout: 60_000 });
  }

  private async deleteExpired(before: Date, claim: Claim): Promise<void> {
    for (;;) {
      await claim.renewClaim();
      const deleted = await this.prisma.$executeRaw(Prisma.sql`DELETE FROM recommendation_events WHERE occurred_at < ${before} ORDER BY occurred_at LIMIT 5000`);
      if (deleted < 5000) return;
    }
  }
}

const firstDayOf = (startedAt: Date) => new Date(Math.floor(startedAt.getTime() / DAY) * DAY - (METRICS_WINDOW_DAYS - 1) * DAY);

const SECTION_METRICS = ['views', 'clickedViews', 'clicks', 'productImpressions', 'cartAdds', 'orders', 'items', 'units', 'revenue'] as const;
type SectionRow = { day: string; section: string; audience: string } & Record<(typeof SECTION_METRICS)[number], number>;

const METRICS = ['impressions', 'clicks', 'cartAdds', 'purchases'] as const;
type Metric = (typeof METRICS)[number];
type MetricRow = { section: string; productId: string } & Record<Metric, number>;

const bySection = (rows: ReadonlyArray<{ section: string; productId: string }>) =>
  [...new Set(rows.map((row) => row.section))].map((section) => ({ section, productId: { in: rows.filter((row) => row.section === section).map((row) => row.productId) } }));

const reportOf = (value: unknown): RefreshReport | null => (typeof value === 'object' && value !== null && 'failuresSince' in value ? (value as RefreshReport) : null);

/** 0 to 1. */
export function popularityScore(orders: number, mostOrders: number, ratingAverage: number, ratingCount: number): number {
  const sales = Math.log1p(orders) / Math.log1p(Math.max(1, mostOrders));
  const rating = (ratingAverage * ratingCount + RATING_PRIOR.mean * RATING_PRIOR.weight) / (ratingCount + RATING_PRIOR.weight) / 5;
  return round(0.7 * sales + 0.3 * rating, 5);
}

interface Pair { productId: string; relatedId: string; orders: number; customers: number; confidence: number; lift: number }

/**
 * Counts in how many orders, and for how many customers, two products were bought together. Most pairs of a big shop occur
 * once and are not needed, so for those only one number is kept; IDs are numbered instead of repeated.
 */
export class PairCounter {
  private total = 0;
  private readonly numbers = new Map<string, number>();
  private readonly customers = new Map<string, number>();
  private readonly ids: string[] = [];
  /** By number of the product. */
  private readonly sold: number[] = [];
  /** The pair and the only customer so far. */
  private readonly once = new Map<number, number>();
  private readonly repeated = new Map<number, { orders: number; customers: Set<number> }>();

  add(userId: string, productIds: string[]): void {
    this.total += 1;
    let customer = this.customers.get(userId);
    if (customer === undefined) this.customers.set(userId, (customer = this.customers.size));
    const products = productIds.map((id) => {
      let product = this.numbers.get(id);
      if (product === undefined) {
        product = this.ids.push(id) - 1;
        this.numbers.set(id, product);
        this.sold.push(0);
      }
      this.sold[product]! += 1;
      return product;
    });
    products.sort((a, b) => a - b);
    products.forEach((a, index) => {
      for (const b of products.slice(index + 1)) {
        const pair = a * MAX_PRODUCTS + b;
        const known = this.repeated.get(pair);
        if (known) {
          known.orders += 1;
          known.customers.add(customer);
          continue;
        }
        const first = this.once.get(pair);
        if (first === undefined) this.once.set(pair, customer);
        else {
          this.once.delete(pair);
          this.repeated.set(pair, { orders: 2, customers: new Set([first, customer]) });
        }
      }
    });
  }

  /** For each product the ones it was bought with most often; of equally frequent ones the less common product. */
  result(): Pair[] {
    const byProduct = new Map<number, Pair[]>();
    const push = (product: number, related: number, orders: number, customers: number) => {
      const own = this.sold[product]!;
      const list = byProduct.get(product) ?? [];
      list.push({ productId: this.ids[product]!, relatedId: this.ids[related]!, orders, customers, confidence: orders / own, lift: (orders * this.total) / (own * this.sold[related]!) });
      byProduct.set(product, list);
    };
    for (const [pair, { orders, customers }] of this.repeated) {
      const [a, b] = [Math.floor(pair / MAX_PRODUCTS), pair % MAX_PRODUCTS];
      push(a, b, orders, customers.size);
      push(b, a, orders, customers.size);
    }
    return [...byProduct.values()].flatMap((list) => list.sort((x, y) => y.orders - x.orders || y.lift - x.lift || (x.relatedId < y.relatedId ? -1 : 1)).slice(0, MAX_RELATED));
  }
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function* chunks<T>(items: readonly T[]): Generator<T[]> {
  for (let i = 0; i < items.length; i += CHUNK) yield items.slice(i, i + CHUNK);
}
