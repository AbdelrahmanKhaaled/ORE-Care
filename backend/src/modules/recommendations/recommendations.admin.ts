import { Router, type Request, type RequestHandler } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { PrismaClient } from '../../database/prisma.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { FeatureFlags } from '../features/features.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { isAdult } from '../skin-profile/activity-permission.js';
import { syntheticContext } from '../skin-routine/routine.admin.js';
import type { ProductActivity } from './interest.js';
import { METRICS_WINDOW_DAYS, SECTIONS, saveRecommendationSettingsSchema, type RecommendationSettingsService, type SaveRecommendationSettingsInput } from './recommendation-settings.js';
import { reason, titleOf } from './recommendation-texts.js';
import { recommendationPreviewSchema, type RecommendationPreviewInput } from './recommendations.validation.js';
import { PURCHASE_ATTRIBUTION_DAYS, type RecommendationRefreshService } from './refresh.service.js';
import type { SectionsService } from './sections.service.js';

const MAX_PREVIEW_ROWS = 30;

/** Settings, a trial run with a made-up customer and totals. Holds and shows nothing about a real customer. */
export class RecommendationsAdminService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly settings: RecommendationSettingsService,
    private readonly sections: SectionsService,
    private readonly refresher: RecommendationRefreshService,
    private readonly features: FeatureFlags,
    private readonly audit: AuditService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  getSettings() {
    return this.settings.getState();
  }

  saveSettings(input: SaveRecommendationSettingsInput, audit: AuditActorContext) {
    return this.settings.save(input, audit);
  }

  async refresh(audit: AuditActorContext) {
    const result = await this.refresher.runSoon();
    await this.audit.log({ ...audit, action: 'RECOMMENDATION_REFRESH_REQUESTED', module: 'SETTINGS', entityType: 'BackgroundJob', entityId: 'recommendation-refresh', oldValue: null, newValue: null });
    return result;
  }

  /** How the engine is doing: whether it is released, when the totals were made and how each section was used. */
  async getStatus() {
    const since = new Date(this.now().getTime() - METRICS_WINDOW_DAYS * 24 * 60 * 60_000);
    const [refresh, used] = await Promise.all([
      this.refresher.status(),
      this.prisma.recommendationMetricDaily.groupBy({ by: ['section'], where: { day: { gte: since } }, _sum: { impressions: true, clicks: true, cartAdds: true, purchases: true } }),
    ]);
    return {
      released: this.features.personalizedRecommendations,
      refresh,
      usage: {
        days: METRICS_WINDOW_DAYS,
        purchaseAttributionDays: PURCHASE_ATTRIBUTION_DAYS,
        /** Impressions are counted per product shown. */
        sections: SECTIONS.map((section) => {
          const sum = used.find((row) => row.section === section)?._sum;
          return { section, impressions: sum?.impressions ?? 0, clicks: sum?.clicks ?? 0, cartAdds: sum?.cartAdds ?? 0, purchases: sum?.purchases ?? 0 };
        }),
      },
    };
  }

  /** Runs the real ranking and explains it, including why products were left out. Works while the feature is not released. */
  async preview({ config, viewer, profile, activity }: RecommendationPreviewInput) {
    const now = this.now();
    const byProduct = new Map<string, ProductActivity>();
    const note = (ids: string[], what: Omit<ProductActivity, 'productId'>) => ids.forEach((productId) => byProduct.set(productId, { ...byProduct.get(productId), productId, ...what }));
    const saved = await this.settings.getState();
    const used = config ?? saved.config;
    const declined = profile?.personalization === 'DECLINED';
    // Exactly what happens for a real customer: without permission, or an adult's age, neither answers nor history are looked at.
    const agreed = viewer === 'CUSTOMER' && !declined;
    const restricted = agreed && profile !== null && !isAdult(profile.ageRange);
    const allowed = agreed && !restricted;
    if (!allowed) activity = { viewed: [], wishlisted: [], purchased: [], notInterested: [] };
    note(activity.viewed, { views: { count: 1, lastAt: now } });
    note(activity.wishlisted, { wishlistedAt: now });
    note(activity.purchased, { purchasedAt: now });
    note(activity.notInterested, { notInterestedAt: now });

    const explained = await this.sections.explain({ profile: allowed && profile ? syntheticContext(profile) : null, allergens: (agreed && profile?.allergyIngredientIds) || [], activity: [...byProduct.values()] }, used);
    const candidates = explained.candidates.slice(0, MAX_PREVIEW_ROWS);
    const excluded = explained.excluded.slice(0, MAX_PREVIEW_ROWS);
    const ids = [...new Set([...candidates, ...excluded, ...(explained.result?.picks ?? [])].map((row) => row.id))];
    const names = new Map((await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, nameAr: true, nameEn: true, sku: true } })).map((p) => [p.id, p]));
    const ref = (id: string) => names.get(id)!;
    const byReason = new Map<string, number>();
    for (const refused of explained.excluded) for (const why of refused.reasons) byReason.set(why, (byReason.get(why) ?? 0) + 1);
    return {
      synthetic: true as const,
      viewer: { state: viewer === 'GUEST' ? ('SIGN_IN' as const) : declined ? ('OFF' as const) : ('ON' as const), profileUsed: allowed && profile !== null, activityUsed: byProduct.size > 0 },
      /** Null while unsaved settings are tried. */
      settingsVersion: config ? null : saved.version,
      limits: { candidates: used.limits.candidates, itemsPerSection: used.limits.itemsPerSection, rowsShown: MAX_PREVIEW_ROWS },
      /** What was not known about the customer. */
      missing: [
        ...(viewer === 'GUEST' ? (['NOT_SIGNED_IN'] as const) : declined ? (['PERMISSION_DECLINED'] as const) : profile === null ? (['NO_PROFILE'] as const) : []),
        ...(restricted ? (['AGE_RESTRICTED'] as const) : []),
        ...(allowed && profile?.allergiesUnknown ? (['ALLERGIES_UNKNOWN'] as const) : []),
        ...(byProduct.size === 0 ? (['NO_ACTIVITY'] as const) : []),
      ],
      /** Too few products suit this customer, so they see the general list under its own name. */
      fallback: explained.result !== null && explained.result.basis !== 'PERSONAL',
      excludedByReason: [...byReason].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)),
      weights: explained.weights,
      result: explained.result && {
        ...titleOf('FOR_YOU', explained.result.basis),
        basis: explained.result.basis,
        personalized: explained.result.basis === 'PERSONAL',
        items: explained.result.picks.map(({ id, reasons }) => ({ product: ref(id), reasons: reasons.map(reason) })),
      },
      candidates: candidates.map(({ id, score, signals, reasons }) => ({ product: ref(id), score, signals, reasons: reasons.map(reason) })),
      candidateCount: explained.candidates.length,
      excluded: excluded.map(({ id, reasons }) => ({ product: ref(id), reasons })),
      excludedCount: explained.excluded.length,
    };
  }
}

/** Mounted under the admin router, which already enforces authentication and the admin roles. */
export function createRecommendationsAdminRoutes(service: RecommendationsAdminService, permit: PermissionGuard): Router {
  const router = Router();
  const view = permit(PermissionCode.SETTINGS_VIEW);
  const update = permit(PermissionCode.SETTINGS_UPDATE);
  const handle = (message: string, work: (req: Request, audit: AuditActorContext) => Promise<unknown>): RequestHandler => async (req, res) => {
    sendSuccess(res, await work(req, requestAudit(req)), message);
  };

  router.get('/settings', view, handle('Settings retrieved successfully', () => service.getSettings()));
  router.put('/settings', update, validate({ body: saveRecommendationSettingsSchema }),
    handle('Settings saved', (req, audit) => service.saveSettings(getValidated<SaveRecommendationSettingsInput>(req, 'body'), audit)));
  router.get('/status', view, handle('Status retrieved successfully', () => service.getStatus()));
  router.post('/refresh', permit([PermissionCode.SKIN_OPERATIONS_MANAGE, PermissionCode.SETTINGS_UPDATE]), handle('Refresh requested', (_req, audit) => service.refresh(audit)));
  router.post('/preview', view, validate({ body: recommendationPreviewSchema }), handle('Preview created', (req) => service.preview(getValidated<RecommendationPreviewInput>(req, 'body'))));
  return router;
}
