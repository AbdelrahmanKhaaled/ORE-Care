import { Router, type RequestHandler } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { requireRole } from '../../common/middlewares/role.middleware.js';
import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { orderIdParamSchema } from '../orders/orders.validation.js';
import {
  type IntegrationReconciliationService, type ListOperationsQuery, type ResolveOperationInput,
  listOperationsQuerySchema, resolveOperationSchema,
} from './integration-reconciliation.service.js';

/**
 * Staff-only visibility and reconciliation for stuck INBUCO / Logestechs operations. Existing permissions only:
 * ORDERS_VIEW reads, ORDERS_UPDATE_STATUS reconciles. A no-op (identical repeat, lost race) writes no audit row.
 */
export function createIntegrationOpsRoutes(service: IntegrationReconciliationService, auth: RequestHandler,
  permit: (code: string) => RequestHandler) {
  const router = Router();
  const admin = [auth, requireRole('ADMIN', 'SUPER_ADMIN')] as const;

  router.get('/admin/integration-operations', ...admin, permit(PermissionCode.ORDERS_VIEW), validate({ query: listOperationsQuerySchema }), async (req, res) => {
    sendSuccess(res, await service.list(getValidated<ListOperationsQuery>(req, 'query')), 'Integration operations retrieved');
  });

  router.post('/:id/integration/resolve', ...admin, permit(PermissionCode.ORDERS_UPDATE_STATUS),
    validate({ params: orderIdParamSchema, body: resolveOperationSchema }), async (req, res) => {
      if (!req.user) throw AppError.unauthorized();
      const { id } = getValidated<{ id: string }>(req, 'params');
      const body = getValidated<ResolveOperationInput>(req, 'body');
      // The audit row is written inside the same transaction as the change, and only when something changed.
      const result = await service.resolve(id, body, auditContextFromRequest(req));
      sendSuccess(res, result, result.changed ? 'Integration operation resolved' : 'Integration operation already in that state');
    });
  return router;
}
