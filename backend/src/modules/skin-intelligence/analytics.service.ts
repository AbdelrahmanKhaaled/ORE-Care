import { STORE_CURRENCY } from '../../config/currency.js';
import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CART_ATTRIBUTION_MS } from '../recommendations/behaviour.js';
import { METRICS_WINDOW_DAYS, SECTIONS, type RecommendationSettingsService } from '../recommendations/recommendation-settings.js';
import { PURCHASE_ATTRIBUTION_DAYS, type RecommendationRefreshService } from '../recommendations/refresh.service.js';
import type { CounterMetric } from './counters.js';
import { dayOf, momentsOf, periodOf, rate, seriesOf, SMALL_COHORT, suppress, tooFew, type Period } from './periods.js';
import type { ProductPerformanceQuery, RangeQuery } from './skin-intelligence.validation.js';

type Rows = Array<Record<string, unknown>>;
const USE = ['views', 'clickedViews', 'clicks', 'productImpressions', 'cartAdds', 'orders', 'items', 'units', 'revenue'] as const;
type Use = Record<(typeof USE)[number], number>;
const NO_USE: Use = { views: 0, clickedViews: 0, clicks: 0, productImpressions: 0, cartAdds: 0, orders: 0, items: 0, units: 0, revenue: 0 };

const num = (value: unknown) => Number(value ?? 0);
const sqlDay = (column: Prisma.Sql) => Prisma.sql`DATE_FORMAT(${column}, '%Y-%m-%d')`;
const asDay = (value: Date | null | undefined) => (value ? dayOf(value) : null);

/** Every rate has one denominator, named in the documentation, and is null without one. */
const withRates = (use: Use) => ({
  ...use,
  /** Of the seen sections, how many had a product opened. */
  viewClickRate: rate(use.clickedViews, use.views),
  /** Of the products shown, how many were opened. */
  productClickRate: rate(use.clicks, use.productImpressions),
  /** Of the opened products, how many were added to the cart within a day. */
  cartAddRate: rate(use.cartAdds, use.clicks),
});

/**
 * Totals for the dashboard. Every number is a count over many customers: nothing here reads or returns an answer, an allergy or
 * who someone is. Small groups of customers are not shown.
 */
export class IntelligenceAnalyticsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly refresher: Pick<RecommendationRefreshService, 'status'>,
    private readonly settings: Pick<RecommendationSettingsService, 'getConfig'>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // ---------------------------------------------------------------------------
  // Recommendations
  // ---------------------------------------------------------------------------

  async recommendations(query: RangeQuery) {
    const period = periodOf(query, this.now());
    const days = { gte: new Date(period.from), lte: new Date(period.to) };
    const [grouped, daily, first, status, feedback, coverage, answers] = await Promise.all([
      this.prisma.recommendationSectionDaily.groupBy({ by: ['section', 'audience'], where: { day: days }, _sum: sums() }),
      this.prisma.recommendationSectionDaily.findMany({ where: { day: days, section: 'ALL', audience: 'ALL' }, orderBy: { day: 'asc' } }),
      this.prisma.recommendationSectionDaily.aggregate({ _min: { day: true } }),
      this.refresher.status(),
      this.prisma.recommendationEvent.count({ where: { type: 'NOT_INTERESTED', occurredAt: { gte: momentsOf(period).since, lt: momentsOf(period).until } } }),
      this.recommendationCoverage(),
      this.sectionAnswers(period),
    ]);
    const use = new Map(grouped.map((row) => [`${row.section}|${row.audience}`, toUse(row._sum)]));
    const of = (section: string, audience: string) => withRates(use.get(`${section}|${audience}`) ?? NO_USE);
    const availableFrom = asDay(first._min.day);
    return {
      period,
      currency: STORE_CURRENCY,
      /** Null: nothing has been recorded yet. Earlier days are unknown, not zero. */
      availableFrom,
      freshness: { lastRefreshAt: status.lastRefreshAt, stale: status.stale, recalculatedDays: METRICS_WINDOW_DAYS },
      attribution: { cartHours: CART_ATTRIBUTION_MS / 3_600_000, orderDays: PURCHASE_ATTRIBUTION_DAYS, rule: 'LAST_CLICK_SAME_PRODUCT' as const },
      totals: of('ALL', 'ALL'),
      audiences: (['PERSONAL', 'GENERAL', 'UNKNOWN'] as const).map((audience) => ({ audience, ...of('ALL', audience) })),
      sections: SECTIONS.map((section) => ({
        section,
        ...of(section, 'ALL'),
        personal: of(section, 'PERSONAL'),
        general: of(section, 'GENERAL'),
        answers: answers.sections.get(section) ?? null,
      })),
      series: seriesOf(period, USE, daily.map((row) => ({ ...toUse(row), day: dayOf(row.day) })), availableFrom),
      answers: { availableFrom: answers.availableFrom, forYou: answers.forYou, exclusions: answers.exclusions },
      /** Products customers asked not to see again, given in this period. Withdrawn permission removes them. */
      notInterested: feedback,
      coverage: { ...coverage, popularityRefreshedAt: status.lastRefreshAt },
    };
  }

  /** What each product was shown for and what followed. Purchases belong to the day of the click here. */
  async products(query: ProductPerformanceQuery) {
    const period = periodOf(query, this.now());
    const where = Prisma.sql`m.day >= ${period.from} AND m.day <= ${period.to} ${query.section ? Prisma.sql`AND m.section = ${query.section}` : Prisma.empty}`;
    const order = { impressions: Prisma.sql`impressions`, clicks: Prisma.sql`clicks`, cartAdds: Prisma.sql`cartAdds`, purchases: Prisma.sql`purchases` }[query.sort];
    const [rows, [count]] = await Promise.all([
      this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT t.*, p.name, p.name_ar AS nameAr, p.name_en AS nameEn, p.sku FROM (
          SELECT m.product_id AS id, SUM(m.impressions) AS impressions, SUM(m.clicks) AS clicks, SUM(m.cart_adds) AS cartAdds, SUM(m.purchases) AS purchases
          FROM recommendation_metrics_daily m WHERE ${where} GROUP BY m.product_id ORDER BY ${order} DESC, m.product_id LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}
        ) t JOIN products p ON p.id = t.id ORDER BY t.${order} DESC, t.id`),
      this.prisma.$queryRaw<Rows>(Prisma.sql`SELECT COUNT(DISTINCT m.product_id) AS total FROM recommendation_metrics_daily m WHERE ${where}`),
    ]);
    const total = num(count?.total);
    return {
      period,
      items: rows.map((row) => {
        const [impressions, clicks, cartAdds, purchases] = [num(row.impressions), num(row.clicks), num(row.cartAdds), num(row.purchases)];
        return {
          product: { id: String(row.id), name: String(row.name), nameAr: (row.nameAr as string | null) ?? null, nameEn: (row.nameEn as string | null) ?? null, sku: (row.sku as string | null) ?? null },
          impressions, clicks, clickRate: rate(clicks, impressions), cartAdds, purchases,
        };
      }),
      pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
    };
  }

  private async recommendationCoverage() {
    const { boughtTogether } = await this.settings.getConfig();
    const [[row], [pairs]] = await Promise.all([
      this.prisma.$queryRaw<Rows>`
        SELECT COUNT(*) AS active, SUM(s.order_count > 0) AS sold FROM products p LEFT JOIN product_recommendation_stats s ON s.product_id = p.id WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL`,
      this.prisma.$queryRaw<Rows>`
        SELECT COUNT(DISTINCT c.product_id) AS products, COUNT(*) AS pairs FROM product_copurchases c JOIN products p ON p.id = c.product_id
        WHERE c.order_count >= ${boughtTogether.minOrders} AND c.customer_count >= ${boughtTogether.minCustomers} AND c.lift >= ${boughtTogether.minLift} AND p.status = 'ACTIVE' AND p.deleted_at IS NULL`,
    ]);
    const active = num(row?.active);
    return {
      activeProducts: active,
      productsWithSales: num(row?.sold),
      /** With at least one other product that is bought together often enough under the current settings. */
      productsBoughtTogether: num(pairs?.products),
      boughtTogetherShare: rate(num(pairs?.products), active),
      /** Both directions of a pair count. */
      boughtTogetherLinks: num(pairs?.pairs),
    };
  }

  /** How the API answered when sections were asked for. */
  private async sectionAnswers(period: Period) {
    const [counts, availableFrom] = await Promise.all([this.counts(period, ['SECTION_SHOWN', 'SECTION_OMITTED', 'PERSONAL_EXCLUSION']), this.countersSince()]);
    type Answers = { shown: number; bases: Record<string, number>; omitted: Record<string, number> };
    const sections = new Map<string, Answers>();
    for (const metric of ['SECTION_SHOWN', 'SECTION_OMITTED'] as const) {
      for (const [label, total] of counts.get(metric) ?? []) {
        const [section, detail] = label.split(':') as [string, string];
        const entry = sections.get(section) ?? { shown: 0, bases: {}, omitted: {} };
        if (metric === 'SECTION_SHOWN') {
          entry.shown += total;
          entry.bases[detail] = total;
        } else entry.omitted[detail] = total;
        sections.set(section, entry);
      }
    }
    const { shown = 0, bases = {}, omitted = {} } = sections.get('FOR_YOU') ?? {};
    const personal = bases.PERSONAL ?? 0;
    const left = Object.values(omitted).reduce((sum, total) => sum + total, 0);
    return {
      availableFrom,
      sections,
      /** Requests for "for you": answered personally, answered with the general list, or left out. */
      forYou: { requests: shown + left, personal, general: shown - personal, omitted: left, generalShare: rate(shown - personal, shown) },
      exclusions: suppress([...(counts.get('PERSONAL_EXCLUSION') ?? [])].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1))),
    };
  }

  // ---------------------------------------------------------------------------
  // Routines
  // ---------------------------------------------------------------------------

  async routines(query: RangeQuery) {
    const period = periodOf(query, this.now());
    const { since, until } = momentsOf(period);
    const made = Prisma.sql`r.engine_version IS NOT NULL AND r.created_at >= ${since} AND r.created_at < ${until}`;
    const [counts, countersFrom, [totals], daily, periods, [first], current] = await Promise.all([
      this.counts(period, ['ROUTINE_REQUEST', 'ROUTINE_BLOCKED', 'ROUTINE_CART_PRODUCT', 'ROUTINE_REMINDER']),
      this.countersSince(),
      this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT COUNT(*) AS saved, COUNT(DISTINCT r.user_id) AS customers, SUM(r.request_hash IS NOT NULL) AS made, SUM(r.request_hash IS NOT NULL AND r.replaced_routine_id IS NOT NULL) AS regenerated,
          SUM(r.request_hash IS NULL) AS replacements, SUM(r.status = 'COMPLETE') AS complete, SUM(r.status = 'PARTIAL') AS partly, SUM(r.complexity = 'BASIC') AS basic, SUM(r.complexity = 'COMPLETE') AS full
        FROM routines r WHERE ${made}`),
      this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT ${sqlDay(Prisma.sql`r.created_at`)} AS day, SUM(r.request_hash IS NOT NULL) AS made, SUM(r.request_hash IS NULL) AS replacements FROM routines r WHERE ${made} GROUP BY day`),
      this.prisma.$queryRaw<Rows>(Prisma.sql`
        SELECT s.period, COUNT(DISTINCT s.routine_id) AS routines, COUNT(DISTINCT CASE WHEN s.product_id IS NOT NULL THEN s.routine_id END) AS withProducts,
          SUM(s.is_required) AS required, SUM(s.is_required AND s.product_id IS NOT NULL) AS filled
        FROM routine_steps s JOIN routines r ON r.id = s.routine_id WHERE ${made} GROUP BY s.period`),
      this.prisma.$queryRaw<Rows>`SELECT MIN(created_at) AS at FROM routines WHERE engine_version IS NOT NULL`,
      this.currentRoutines(),
    ]);
    const label = (metric: CounterMetric, name: string) => counts.get(metric)?.get(name) ?? 0;
    const requests = counts.get('ROUTINE_REQUEST') ?? new Map<string, number>();
    const repeated = label('ROUTINE_REQUEST', 'REPLAYED');
    const succeeded = label('ROUTINE_REQUEST', 'COMPLETE') + label('ROUTINE_REQUEST', 'PARTIAL');
    const attempts = [...requests.values()].reduce((sum, total) => sum + total, 0) - repeated;
    const availableFrom = first?.at ? dayOf(first.at as Date) : null;
    const reminders = [...(counts.get('ROUTINE_REMINDER') ?? [])];
    return {
      period,
      /** Counted when customers ask. A repeated request with the same key is not another attempt. */
      requests: {
        availableFrom: countersFrom,
        attempts, repeated, succeeded, successRate: rate(succeeded, attempts),
        outcomes: [...requests].filter(([outcome]) => outcome !== 'REPLAYED').map(([outcome, count]) => ({ outcome, count })).sort((a, b) => b.count - a.count || (a.outcome < b.outcome ? -1 : 1)),
        blockedBy: suppress([...(counts.get('ROUTINE_BLOCKED') ?? [])].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1))),
      },
      /** Counted from the saved routines that still exist: a customer who deletes theirs disappears from the past as well. */
      saved: {
        availableFrom,
        total: num(totals?.saved), customers: num(totals?.customers), made: num(totals?.made), regenerated: num(totals?.regenerated), replacements: num(totals?.replacements),
        complete: num(totals?.complete), partial: num(totals?.partly), basic: num(totals?.basic), full: num(totals?.full),
        periods: (['MORNING', 'NIGHT'] as const).map((name) => {
          const row = periods.find((entry) => entry.period === name);
          return { period: name, routines: num(row?.routines), withProducts: num(row?.withProducts), requiredSteps: num(row?.required), filledSteps: num(row?.filled), filledShare: rate(num(row?.filled), num(row?.required)) };
        }),
      },
      series: seriesOf(period, ['made', 'replacements'], daily.map((row) => ({ day: String(row.day), made: num(row.made), replacements: num(row.replacements) })), availableFrom),
      cart: { availableFrom: countersFrom, productsAdded: label('ROUTINE_CART_PRODUCT', 'ADDED') },
      reminders: { availableFrom: countersFrom, sent: label('ROUTINE_REMINDER', 'SENT'), failed: label('ROUTINE_REMINDER', 'FAILED'), outcomes: reminders.map(([outcome, count]) => ({ outcome, count })).sort((a, b) => b.count - a.count || (a.outcome < b.outcome ? -1 : 1)) },
      current,
    };
  }

  /**
   * The active routines of this moment, and why some must be checked again. The reasons the database can compare; what depends
   * on allergies or on combinations is only decided when a customer opens the routine, and is not repeated here.
   */
  private async currentRoutines() {
    const [row] = await this.prisma.$queryRaw<Rows>`
      SELECT COUNT(*) AS active, SUM(a.reminders) AS reminders, SUM(a.profile) AS profile, SUM(a.template) AS template, SUM(a.gone) AS gone, SUM(a.changed) AS changed, SUM(a.consent) AS consent,
        SUM(a.profile OR a.template OR a.gone OR a.changed OR a.consent) AS stale
      FROM (
        SELECT r.reminders_enabled AS reminders, r.profile_version <> COALESCE(sp.version, 0) AS profile, r.template_version <> t.version AS template,
          COALESCE((SELECT c.granted FROM skin_personalization_consents c WHERE c.user_id = r.user_id ORDER BY c.created_at DESC, c.id DESC LIMIT 1), 0) = 0 AS consent,
          EXISTS (SELECT 1 FROM routine_steps s JOIN products p ON p.id = s.product_id WHERE s.routine_id = r.id AND (p.status <> 'ACTIVE' OR p.deleted_at IS NOT NULL)) AS gone,
          EXISTS (SELECT 1 FROM routine_steps s JOIN product_intelligence pi ON pi.product_id = s.product_id
            WHERE s.routine_id = r.id AND (pi.review_status <> 'APPROVED' OR pi.routine_enabled = 0 OR pi.safety_version <> s.safety_version)) AS changed
        FROM routines r CROSS JOIN (SELECT COALESCE(MAX(version), 1) AS version FROM routine_templates) t LEFT JOIN skin_profiles sp ON sp.user_id = r.user_id
        WHERE r.active_user_id IS NOT NULL AND r.engine_version IS NOT NULL
      ) a`;
    return {
      active: num(row?.active),
      withReminders: num(row?.reminders),
      stale: num(row?.stale),
      /** One routine can have several reasons. */
      staleBecause: suppress([
        { reason: 'PRODUCT_INFORMATION_CHANGED', count: num(row?.changed) },
        { reason: 'NO_LONGER_OFFERED', count: num(row?.gone) },
        { reason: 'PROFILE_CHANGED', count: num(row?.profile) },
        { reason: 'TEMPLATE_CHANGED', count: num(row?.template) },
        { reason: 'PERSONALIZATION_NOT_ALLOWED', count: num(row?.consent) },
      ]),
    };
  }

  // ---------------------------------------------------------------------------
  // Questionnaire
  // ---------------------------------------------------------------------------

  async questionnaire(query: RangeQuery) {
    const period = periodOf(query, this.now());
    const { since, until } = momentsOf(period);
    const [daily, [totals], [first], versions, [missing], permissions] = await Promise.all([
      this.prisma.$queryRaw<Rows>`
        SELECT DATE_FORMAT(a.submitted_at, '%Y-%m-%d') AS day, COUNT(*) AS submissions FROM skin_questionnaire_responses a
        WHERE a.questionnaire_version IS NOT NULL AND a.submitted_at >= ${since} AND a.submitted_at < ${until} GROUP BY day`,
      this.prisma.$queryRaw<Rows>`
        SELECT COUNT(*) AS customers, SUM(earlier = 0) AS firstTime, SUM(submissions) AS submissions FROM (
          SELECT a.user_id, COUNT(*) AS submissions, EXISTS (SELECT 1 FROM skin_questionnaire_responses b WHERE b.user_id = a.user_id AND b.questionnaire_version IS NOT NULL AND b.submitted_at < ${since}) AS earlier
          FROM skin_questionnaire_responses a WHERE a.questionnaire_version IS NOT NULL AND a.submitted_at >= ${since} AND a.submitted_at < ${until} GROUP BY a.user_id
        ) c`,
      this.prisma.$queryRaw<Rows>`SELECT MIN(submitted_at) AS at FROM skin_questionnaire_responses WHERE questionnaire_version IS NOT NULL`,
      this.prisma.$queryRaw<Rows>`
        SELECT a.questionnaire_version AS version, COUNT(*) AS total FROM skin_profiles sp JOIN skin_questionnaire_responses a ON a.id = sp.current_response_id GROUP BY a.questionnaire_version ORDER BY a.questionnaire_version`,
      // The same rule as `missingAnswers`: "not sure" and "none" are answers.
      this.prisma.$queryRaw<Rows>`
        SELECT COUNT(*) AS profiles, SUM(m.age) AS ageRange, SUM(m.skin) AS skinType, SUM(m.sensitivity) AS sensitivity, SUM(m.concerns) AS concerns, SUM(m.allergies) AS allergies,
          SUM(NOT (m.age OR m.skin OR m.sensitivity OR m.concerns OR m.allergies)) AS complete
        FROM (
          SELECT a.age_range IS NULL AND up.date_of_birth IS NULL AS age, a.skin_type_id IS NULL AND a.skin_type_unknown = 0 AS skin, a.sensitivity IS NULL AS sensitivity,
            a.no_specific_concerns = 0 AND NOT EXISTS (SELECT 1 FROM questionnaire_response_concerns c WHERE c.response_id = a.id) AS concerns, a.allergy_status IS NULL AS allergies
          FROM skin_profiles sp JOIN skin_questionnaire_responses a ON a.id = sp.current_response_id LEFT JOIN user_profiles up ON up.user_id = sp.user_id
        ) m`,
      this.prisma.$queryRaw<Rows>`
        SELECT d.decision, COUNT(*) AS total FROM (
          SELECT COALESCE((SELECT IF(c.granted, 'GRANTED', 'DECLINED') FROM skin_personalization_consents c WHERE c.user_id = sp.user_id ORDER BY c.created_at DESC, c.id DESC LIMIT 1), 'NOT_ASKED') AS decision FROM skin_profiles sp
        ) d GROUP BY d.decision`,
    ]);
    const availableFrom = first?.at ? dayOf(first.at as Date) : null;
    const [submissions, firstTime] = [num(totals?.submissions), num(totals?.firstTime)];
    const profiles = num(missing?.profiles);
    const complete = num(missing?.complete);
    // Also when few are left over: the total would give them away.
    const hidden = tooFew(profiles) || tooFew(complete) || tooFew(profiles - complete);
    /** With so few profiles in all, even which groups are empty says something about the others. */
    const groups = <T extends { count: number }>(rows: T[]) => (tooFew(profiles) ? rows.map((row) => ({ ...row, count: null })) : suppress(rows));
    return {
      period,
      smallCohort: SMALL_COHORT,
      submitted: { availableFrom, submissions, customers: num(totals?.customers), firstTime, updates: submissions - firstTime },
      series: seriesOf(period, ['submissions'], daily.map((row) => ({ day: String(row.day), submissions: num(row.submissions) })), availableFrom),
      /** Opening the questionnaire and leaving it halfway are not recorded, so these cannot be calculated. */
      unavailable: [
        { metric: 'STARTED' as const, reason: 'NOT_RECORDED' as const },
        { metric: 'COMPLETION_RATE' as const, reason: 'NOT_RECORDED' as const },
        { metric: 'ABANDONMENT_BY_STEP' as const, reason: 'NOT_RECORDED' as const },
      ],
      /** The saved profiles of this moment. A null count is a group of fewer than `smallCohort` customers. */
      current: {
        profiles,
        complete: hidden ? null : complete,
        completeShare: hidden ? null : rate(complete, profiles),
        versions: groups(versions.map((row) => ({ version: row.version === null ? null : num(row.version), count: num(row.total) }))),
        missing: groups((['ageRange', 'skinType', 'sensitivity', 'concerns', 'allergies'] as const).map((question) => ({ question, count: num(missing?.[question]) }))),
        permission: groups((['GRANTED', 'DECLINED', 'NOT_ASKED'] as const).map((status) => ({ status, count: num(permissions.find((row) => row.decision === status)?.total) }))),
      },
    };
  }

  // ---------------------------------------------------------------------------

  private async counts(period: Period, metrics: CounterMetric[]): Promise<Map<CounterMetric, Map<string, number>>> {
    const rows = await this.prisma.skinIntelligenceCounter.groupBy({ by: ['metric', 'label'], where: { metric: { in: metrics }, day: { gte: new Date(period.from), lte: new Date(period.to) } }, _sum: { total: true } });
    const counts = new Map<CounterMetric, Map<string, number>>();
    for (const row of rows) {
      const metric = row.metric as CounterMetric;
      counts.set(metric, (counts.get(metric) ?? new Map<string, number>()).set(row.label, row._sum.total ?? 0));
    }
    return counts;
  }

  /** The first day anything was counted. Null: nothing yet. */
  private async countersSince(): Promise<string | null> {
    return asDay((await this.prisma.skinIntelligenceCounter.aggregate({ _min: { day: true } }))._min.day);
  }
}

const sums = () => Object.fromEntries(USE.map((field) => [field, true])) as Record<(typeof USE)[number], true>;
const toUse = (row: Record<(typeof USE)[number], unknown>): Use => Object.fromEntries(USE.map((field) => [field, num(row[field])])) as Use;
