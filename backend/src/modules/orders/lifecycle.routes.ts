import { Router, type RequestHandler } from 'express';
import { z } from 'zod';

import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { BackgroundJobStatus } from '../../generated/prisma/enums.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { AuditService } from '../audit/audit.service.js';
import type { LogestechsWebhookService } from '../integrations/logestechs-webhook.service.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { OrdersService } from './orders.service.js';
import { orderIdParamSchema } from './orders.validation.js';

const uuidParam = z.object({ id: z.string().trim().pipe(z.uuid({ message: 'ID must be a valid UUID' })) });
const page = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
const jobListQuery = z.object({
  ...page,
  status: z.enum(Object.values(BackgroundJobStatus) as [BackgroundJobStatus, ...BackgroundJobStatus[]]).optional(),
  type: z.string().trim().max(60).optional(),
});
const webhookListQuery = z.object({ ...page, status: z.enum(['RECEIVED', 'PROCESSED', 'UNRESOLVED', 'IGNORED', 'FAILED']).optional() });

/**
 * Order lifecycle endpoints:
 *  - customer: GET /orders/:id/tracking (owner only; sanitized timeline, carrier tracking, expected delivery, completion);
 *  - administrators: GET /orders/:id/timeline (operational timeline), background jobs (failed / dead-letter visibility and retry),
 *    Logestechs webhook deliveries (unresolved visibility and reprocessing). Retries and reprocessing are audited.
 */
export function createLifecycleRoutes(deps: {
  service: OrdersService;
  jobs?: JobQueue;
  webhooks?: LogestechsWebhookService | null;
  auth: RequestHandler;
  permit: (code: string) => RequestHandler;
  audit: AuditService;
}): Router {
  const { service, jobs, webhooks, auth, permit, audit } = deps;
  const router = Router();
  router.use(auth);
  const admin = requireRole('ADMIN', 'SUPER_ADMIN');
  const view = permit(PermissionCode.ORDERS_VIEW);
  const mutate = permit(PermissionCode.ORDERS_UPDATE_STATUS);
  const userId = (req: { user?: { id: string } }) => {
    if (!req.user) throw AppError.unauthorized();
    return req.user.id;
  };
  const record = (req: Parameters<typeof auditContextFromRequest>[0], action: string, entityType: string, entityId: string) =>
    audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action, entityType, entityId });

  /**
   * @openapi
   * /orders/admin/jobs:
   *   get:
   *     summary: Background jobs (outbox, scheduler, shipment creation, push delivery) with failures and dead letters
   *     tags: [Orders]
   *     security: [{ BearerAuth: [] }]
   */
  router.get('/admin/jobs', admin, view, validate({ query: jobListQuery }), async (req, res) => {
    if (!jobs) throw AppError.serviceUnavailable('Background jobs are not configured');
    sendSuccess(res, await jobs.list(getValidated<z.infer<typeof jobListQuery>>(req, 'query')), 'Jobs retrieved');
  });

  /**
   * @openapi
   * /orders/admin/jobs/{id}/retry:
   *   post:
   *     summary: Retry a DEAD or CANCELLED job (handlers re-check the business state; audited)
   *     tags: [Orders]
   *     security: [{ BearerAuth: [] }]
   */
  router.post('/admin/jobs/:id/retry', admin, mutate, validate({ params: uuidParam }), async (req, res) => {
    if (!jobs) throw AppError.serviceUnavailable('Background jobs are not configured');
    const { id } = getValidated<{ id: string }>(req, 'params');
    const job = await jobs.retry(id);
    await record(req, 'BACKGROUND_JOB_RETRIED', 'BackgroundJob', id);
    sendSuccess(res, job, 'Job scheduled for retry');
  });

  /**
   * @openapi
   * /orders/admin/logestechs/webhook-events:
   *   get:
   *     summary: Logestechs webhook deliveries (RECEIVED, PROCESSED, UNRESOLVED, IGNORED, FAILED)
   *     tags: [Orders]
   *     security: [{ BearerAuth: [] }]
   */
  router.get('/admin/logestechs/webhook-events', admin, view, validate({ query: webhookListQuery }), async (req, res) => {
    if (!webhooks) throw AppError.serviceUnavailable('The Logestechs webhook is not configured');
    sendSuccess(res, await webhooks.list(getValidated<z.infer<typeof webhookListQuery>>(req, 'query')), 'Webhook events retrieved');
  });

  router.post('/admin/logestechs/webhook-events/:id/reprocess', admin, mutate, validate({ params: uuidParam }), async (req, res) => {
    if (!webhooks) throw AppError.serviceUnavailable('The Logestechs webhook is not configured');
    const { id } = getValidated<{ id: string }>(req, 'params');
    const result = await webhooks.reprocess(id);
    await record(req, 'LOGESTECHS_WEBHOOK_REPROCESSED', 'LogestechsWebhookEvent', id);
    sendSuccess(res, result, 'Webhook delivery scheduled for reprocessing');
  });

  /**
   * @openapi
   * /orders/{id}/timeline:
   *   get:
   *     summary: Operational timeline of an order (administrators; internal notes, sources, provider events, jobs)
   *     tags: [Orders]
   *     security: [{ BearerAuth: [] }]
   */
  router.get('/:id/timeline', admin, view, validate({ params: orderIdParamSchema }), async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await service.getOperationalTimeline(id), 'Order timeline retrieved');
  });

  /**
   * @openapi
   * /orders/{id}/tracking:
   *   get:
   *     summary: Order tracking for the owner (sanitized timeline with customer notes, carrier tracking, expected delivery, completion)
   *     tags: [Orders]
   *     security: [{ BearerAuth: [] }]
   */
  router.get('/:id/tracking', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema }), async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    sendSuccess(res, await service.getTracking(userId(req), id), 'Order tracking retrieved');
  });

  return router;
}
