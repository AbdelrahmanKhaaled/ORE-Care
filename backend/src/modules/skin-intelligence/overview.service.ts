import type { PrismaClient } from '../../database/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { FeatureFlags } from '../features/features.js';
import type { RecommendationSettingsService } from '../recommendations/recommendation-settings.js';
import type { RecommendationRefreshService } from '../recommendations/refresh.service.js';

const count = (condition: Prisma.Sql, name: string) => Prisma.sql`COALESCE(SUM(${condition}), 0) AS ${Prisma.raw(name)}`;

/**
 * What must be true before customers may use a feature. The system can only measure the first group. The second needs a
 * decision or a document from the owner, so the dashboard shows it as open and never as done.
 */
const OWNER_GATES = [
  'MOBILE_INTEGRATION', 'PRIVACY_NOTICE', 'AGE_AND_GUARDIAN_POLICY', 'EXISTING_CUSTOMER_PERMISSION', 'RETENTION_PERIOD', 'ARABIC_REVIEW', 'MARKETING_REVIEW',
  'PRODUCTION_COPY_REHEARSAL', 'DEPLOYMENT_AND_ROLLBACK_PLAN', 'RELEASE_AUTHORISATION',
] as const;

/** The state of the catalogue and of the release at this moment. Holds and reads no customer data. */
export class IntelligenceOverviewService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly features: FeatureFlags,
    private readonly refresher: Pick<RecommendationRefreshService, 'status'>,
    private readonly settings: Pick<RecommendationSettingsService, 'getConfig'>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getOverview() {
    const [catalogue, refresh, config] = await Promise.all([this.catalogue(), this.refresher.status(), this.settings.getConfig()]);
    return {
      /** Counted now. A date filter does not apply to it. */
      countedAt: this.now(),
      catalogue,
      release: {
        ...this.releaseStatus(),
        gates: {
          measured: [
            { code: 'APPROVED_ROUTINE_PRODUCTS' as const, met: catalogue.routineEligible > 0, value: catalogue.routineEligible },
            { code: 'NO_OUTDATED_APPROVALS' as const, met: catalogue.withdrawn === 0, value: catalogue.withdrawn },
            { code: 'TOTALS_UP_TO_DATE' as const, met: !refresh.stale, value: null },
          ],
          /** Outside the system. Nothing here is proof that a gate is met. */
          owner: OWNER_GATES.map((code) => ({ code })),
        },
      },
      refresh: { lastRefreshAt: refresh.lastRefreshAt, nextRunAt: refresh.nextRunAt, stale: refresh.stale, running: refresh.running },
      retention: { days: config.retention.days, deletesExpired: config.retention.deleteExpired },
    };
  }

  /** The switches are set on the server. The dashboard shows them and cannot change them. */
  releaseStatus() {
    return {
      skinRoutine: this.features.skinRoutine,
      personalizedRecommendations: this.features.personalizedRecommendations,
      /** What works for every visitor whatever the switches say. */
      alwaysOn: ['GENERAL_SECTIONS', 'BEST_SELLER_ORDER', 'OLDER_RECOMMENDATIONS_ENDPOINT', 'TOTALS_REFRESH', 'SECTION_USE_COUNTING'] as const,
    };
  }

  /** The same definitions as the filters of the product list, so that every number opens a list of the same length. */
  private async catalogue() {
    const face = Prisma.sql`pi.care_class = 'FACE_SKINCARE'`;
    const active = Prisma.sql`p.status = 'ACTIVE'`;
    const [[row], [rules]] = await Promise.all([
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        SELECT COUNT(*) AS total, ${count(active, 'active')},
          ${count(Prisma.sql`COALESCE(pi.care_class, 'UNCLASSIFIED') <> 'UNCLASSIFIED'`, 'classified')}, ${count(face, 'faceSkincare')},
          ${count(Prisma.sql`pi.missing_fields = ''`, 'complete')},
          ${count(Prisma.sql`pi.review_status = 'PENDING_REVIEW'`, 'pendingReview')}, ${count(Prisma.sql`pi.review_status = 'APPROVED'`, 'approved')}, ${count(Prisma.sql`pi.review_status = 'NEEDS_REVISION'`, 'needsRevision')},
          ${count(Prisma.sql`COALESCE(pi.review_status, 'DRAFT') = 'DRAFT'`, 'draft')},
          ${count(Prisma.sql`pi.approval_withdrawn_by IS NOT NULL`, 'withdrawn')}, ${count(Prisma.sql`pi.approval_withdrawn_by = 'ERP_IDENTITY'`, 'withdrawnByErp')}, ${count(Prisma.sql`pi.approval_withdrawn_by = 'SHARED_DATA'`, 'withdrawnBySharedData')},
          ${count(Prisma.sql`${active} AND ${face} AND pi.routine_enabled = 1 AND pi.review_status = 'APPROVED' AND pi.missing_fields = '' AND d.is_active = 1`, 'routineEligible')},
          ${count(Prisma.sql`${active} AND COALESCE(pi.recommendation_enabled, 1) = 1`, 'recommendationEligible')},
          ${count(Prisma.sql`pi.product_id IS NULL OR pi.missing_fields LIKE '%,INGREDIENTS,%'`, 'missingIngredients')}
        FROM products p LEFT JOIN product_intelligence pi ON pi.product_id = p.id LEFT JOIN routine_step_definitions d ON d.id = pi.routine_step_id WHERE p.deleted_at IS NULL`),
      // Face skincare with an ingredient list, none of which any approved rule mentions, directly or through a group.
      this.prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
        WITH rules AS (SELECT * FROM compatibility_rules WHERE status = 'APPROVED' AND is_active = 1),
          covered AS (
            SELECT left_ingredient_id AS id FROM rules WHERE left_ingredient_id IS NOT NULL UNION SELECT right_ingredient_id FROM rules WHERE right_ingredient_id IS NOT NULL
            UNION SELECT m.ingredient_id FROM rules r JOIN ingredient_groups g ON g.id IN (r.left_group_id, r.right_group_id) AND g.is_active = 1 JOIN ingredient_group_members m ON m.group_id = g.id
          )
        SELECT (SELECT COUNT(*) FROM rules) AS approvedRules, COUNT(*) AS missing
        FROM product_intelligence pi JOIN products p ON p.id = pi.product_id
        WHERE p.deleted_at IS NULL AND p.status = 'ACTIVE' AND ${face} AND EXISTS (SELECT 1 FROM product_ingredients x WHERE x.product_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM product_ingredients x JOIN covered c ON c.id = x.ingredient_id WHERE x.product_id = p.id)`),
    ]);
    const counts = Object.fromEntries(Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)])) as Record<
      | 'total' | 'active' | 'classified' | 'faceSkincare' | 'complete' | 'pendingReview' | 'approved' | 'needsRevision' | 'draft' | 'withdrawn' | 'withdrawnByErp' | 'withdrawnBySharedData'
      | 'routineEligible' | 'recommendationEligible' | 'missingIngredients', number>;
    return { ...counts, missingCompatibility: Number(rules?.missing ?? 0), approvedRules: Number(rules?.approvedRules ?? 0) };
  }
}
