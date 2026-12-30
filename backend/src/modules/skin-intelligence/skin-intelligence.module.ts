import { Router, type Request, type RequestHandler } from 'express';

import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { PrismaClient } from '../../database/prisma.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { FeatureFlags } from '../features/features.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { ProductIntelligenceRepository } from '../product-intelligence/product-intelligence.repository.js';
import { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import type { RecommendationSettingsService } from '../recommendations/recommendation-settings.js';
import type { RecommendationRefreshService } from '../recommendations/refresh.service.js';
import { IntelligenceAnalyticsService } from './analytics.service.js';
import { IntelligenceExportService } from './exports.service.js';
import { IntelligenceOperationsService } from './operations.service.js';
import { IntelligenceOverviewService } from './overview.service.js';
import * as V from './skin-intelligence.validation.js';

export interface SkinIntelligenceAdmin {
  overview: IntelligenceOverviewService;
  analytics: IntelligenceAnalyticsService;
  operations: IntelligenceOperationsService;
  exports: IntelligenceExportService;
}

/** Looks at skin intelligence as a whole for the dashboard. The features themselves do not depend on it. */
export function createSkinIntelligenceAdmin({ database, auditService, jobs, features, refresh, settings }: {
  database: PrismaClient; auditService: AuditService; jobs: JobQueue; features: FeatureFlags; refresh: RecommendationRefreshService; settings: RecommendationSettingsService;
}): SkinIntelligenceAdmin {
  const analytics = new IntelligenceAnalyticsService(database, refresh, settings);
  return {
    analytics,
    overview: new IntelligenceOverviewService(database, features, refresh, settings),
    operations: new IntelligenceOperationsService(database, jobs, refresh, features, auditService),
    exports: new IntelligenceExportService(database, new ProductIntelligenceService(new ProductIntelligenceRepository(database), auditService), analytics, auditService),
  };
}

/**
 * Mounted under the admin router, which already enforces authentication and the admin roles.
 *
 * @openapi
 * /admin/skin-intelligence/overview:
 *   get:
 *     summary: Catalogue snapshot, release status and last refresh (PRODUCTS_VIEW)
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     responses: { 200: { description: Counted at the moment of the request } }
 * /admin/skin-intelligence/analytics/recommendations:
 *   get:
 *     summary: Use of recommendation sections in a period (ANALYTICS_VIEW)
 *     description: Whole UTC days, at most 366. Rates are null without a denominator; days before `availableFrom` are null.
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: from, schema: { type: string, format: date } }
 *       - { in: query, name: to, schema: { type: string, format: date } }
 *       - { in: query, name: interval, schema: { type: string, enum: [day, week] } }
 *     responses: { 200: { description: Totals, sections and time series }, 422: { description: Invalid range } }
 * /admin/skin-intelligence/analytics/routines:
 *   get:
 *     summary: Routine requests, saved routines and reminders in a period (ANALYTICS_VIEW)
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     responses: { 200: { description: Totals and time series } }
 * /admin/skin-intelligence/analytics/questionnaire:
 *   get:
 *     summary: Saved questionnaires and the state of profiles; groups under 10 customers are null (ANALYTICS_VIEW)
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     responses: { 200: { description: Totals and time series } }
 * /admin/skin-intelligence/health:
 *   get:
 *     summary: Release switches, refresh, job queues and freshness (SETTINGS_VIEW)
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     responses: { 200: { description: No job payloads and no secrets } }
 * /admin/skin-intelligence/jobs/{id}/retry:
 *   post:
 *     summary: Queue a failed job again (SKIN_OPERATIONS_MANAGE or SETTINGS_UPDATE)
 *     tags: [Admin]
 *     security: [{ BearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string, format: uuid } }]
 *     responses: { 200: { description: Queued }, 404: { description: Not a skin intelligence job }, 409: { description: JOB_NOT_RETRYABLE } }
 */
export function createSkinIntelligenceRoutes({ overview, analytics, operations, exports }: SkinIntelligenceAdmin, permit: PermissionGuard): Router {
  const router = Router();
  const products = permit(PermissionCode.PRODUCTS_VIEW);
  const reports = permit(PermissionCode.ANALYTICS_VIEW);
  const health = permit([PermissionCode.SETTINGS_VIEW, PermissionCode.SETTINGS_UPDATE, PermissionCode.SKIN_OPERATIONS_MANAGE]);
  const operate = permit([PermissionCode.SKIN_OPERATIONS_MANAGE, PermissionCode.SETTINGS_UPDATE]);
  const range = validate({ query: V.rangeQuerySchema });
  const query = <T>(req: Request) => getValidated<T>(req, 'query');
  const handle = (message: string, work: (req: Request, audit: AuditActorContext) => Promise<unknown>): RequestHandler => async (req, res) => {
    sendSuccess(res, await work(req, requestAudit(req)), message);
  };

  router.get('/overview', products, handle('Overview retrieved successfully', () => overview.getOverview()));
  router.get('/analytics/recommendations', reports, range, handle('Analytics retrieved successfully', (req) => analytics.recommendations(query<V.RangeQuery>(req))));
  router.get('/analytics/recommendations/products', reports, validate({ query: V.productPerformanceQuerySchema }),
    handle('Analytics retrieved successfully', (req) => analytics.products(query<V.ProductPerformanceQuery>(req))));
  router.get('/analytics/routines', reports, range, handle('Analytics retrieved successfully', (req) => analytics.routines(query<V.RangeQuery>(req))));
  router.get('/analytics/questionnaire', reports, range, handle('Analytics retrieved successfully', (req) => analytics.questionnaire(query<V.RangeQuery>(req))));

  router.get('/health', health, handle('Health retrieved successfully', () => operations.health()));
  router.get('/jobs', health, validate({ query: V.jobListQuerySchema }), handle('Jobs retrieved successfully', (req) => operations.listJobs(query<V.JobListQuery>(req))));
  router.post('/jobs/:id/retry', operate, validate({ params: V.jobIdSchema }), handle('Job queued', (req, audit) => operations.retry(getValidated<{ id: string }>(req, 'params').id, audit)));

  router.get('/exports/catalogue.csv', products, validate({ query: V.catalogueExportQuerySchema }), (req, res) => exports.catalogue(query<V.CatalogueExportQuery>(req), res, requestAudit(req)));
  router.get('/exports/recommendations.csv', reports, range, (req, res) => exports.recommendations(query<V.RangeQuery>(req), res, requestAudit(req)));
  router.get('/exports/recommended-products.csv', reports, validate({ query: V.productPerformanceQuerySchema }), (req, res) => exports.recommendedProducts(query<V.ProductPerformanceQuery>(req), res, requestAudit(req)));
  router.get('/exports/routines.csv', reports, range, (req, res) => exports.routines(query<V.RangeQuery>(req), res, requestAudit(req)));
  return router;
}
