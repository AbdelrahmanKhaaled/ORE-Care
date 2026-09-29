import { Router, type RequestHandler } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import { auditListQuerySchema } from '../permissions/permissions.validation.js';
import type { AuditController } from './audit.controller.js';

export function createAuditRoutes(
  controller: AuditController,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();
  router.get('/audit-logs', permit(PermissionCode.AUDIT_VIEW), validate({ query: auditListQuerySchema }), controller.list);
  return router;
}
