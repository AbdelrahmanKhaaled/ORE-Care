import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { orderIdParamSchema, orderListQuerySchema } from '../orders/orders.validation.js';
import type { ReturnsService } from './returns.service.js';
import type { AuditService } from '../audit/audit.service.js';
import { auditContextFromRequest } from '../audit/audit.context.js';

export const returnReasonSchema = z.object({ reason: z.string().trim().min(3).max(2000) }).strict();
export const returnReviewSchema = z.object({ status: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().min(1).max(2000).optional() }).strict();

export function createReturnsRoutes(service: ReturnsService, auth: RequestHandler, permit: (code: string) => RequestHandler, audit: AuditService) {
  const router = Router();
  router.use(auth);
  router.post('/:id/returns', requireRole('CUSTOMER'), validate({ params: orderIdParamSchema, body: returnReasonSchema }), async (req, res) => {
    if (!req.user) throw AppError.unauthorized();
    const { id } = getValidated<{ id: string }>(req, 'params');
    const { reason } = getValidated<{ reason: string }>(req, 'body');
    const result = await service.request(req.user.id, id, reason);
    sendSuccess(res, { id: result.id, status: result.status, reason: result.reason, createdAt: result.createdAt }, 'Return request submitted', 201);
  });
  router.get('/admin/return-requests', requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_VIEW),
    validate({ query: orderListQuerySchema }), async (req, res) => {
      const { page, limit } = getValidated<{ page: number; limit: number }>(req, 'query');
      sendSuccess(res, await service.list(page, limit), 'Return requests retrieved');
    });
  router.patch('/admin/return-requests/:id', requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: returnReviewSchema }), async (req, res) => {
      if (!req.user) throw AppError.unauthorized();
      const { id } = getValidated<{ id: string }>(req, 'params');
      const { status, note } = getValidated<z.infer<typeof returnReviewSchema>>(req, 'body');
      const result = await service.review(req.user.id, id, status, note);
      await audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action: `RETURN_${status}`, entityType: 'ReturnRequest', entityId: id,
        newValue: { status, note: note ?? null } });
      sendSuccess(res, result, 'Return request reviewed');
    });
  router.post('/admin/return-requests/:id/shipment', requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema }), async (req, res) => {
      const { id } = getValidated<{ id: string }>(req, 'params');
      const result = await service.initiate(id);
      await audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action: 'RETURN_SHIPMENT_INITIATED', entityType: 'ReturnRequest', entityId: id });
      sendSuccess(res, result, 'Return shipment initiated');
    });
  const progressSchema = z.object({ status: z.enum(['RETURNED', 'COMPLETED']) }).strict();
  router.patch('/admin/return-requests/:id/status', requireRole('ADMIN', 'SUPER_ADMIN'), permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: progressSchema }), async (req, res) => {
      const { id } = getValidated<{ id: string }>(req, 'params');
      const { status } = getValidated<z.infer<typeof progressSchema>>(req, 'body');
      const result = await service.advance(id, status);
      await audit.log({ ...auditContextFromRequest(req), module: 'ORDERS', action: `RETURN_${status}`, entityType: 'ReturnRequest', entityId: id });
      sendSuccess(res, result, 'Return request status updated');
    });
  return router;
}
