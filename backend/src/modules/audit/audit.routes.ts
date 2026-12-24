import { Router, type RequestHandler } from 'express';

import { validate } from '../../common/middlewares/validation.middleware.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AuditController } from './audit.controller.js';
import { auditIdParamSchema, auditListQuerySchema } from './audit.validation.js';

/** Mounted under the admin router, which already enforces authentication and the admin roles. */
export function createAuditRoutes(
  controller: AuditController,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/audit-logs:
   *   get:
   *     summary: Paginated admin audit trail (newest first)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, minimum: 1, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
   *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: "Action, module, entity, actor name or email" }
   *       - { in: query, name: module, schema: { type: string }, description: "e.g. PRODUCTS, ORDERS" }
   *       - { in: query, name: action, schema: { type: string }, description: "e.g. PRODUCT_UPDATED" }
   *       - { in: query, name: actor, schema: { type: string, format: uuid }, description: "Acting admin id" }
   *       - { in: query, name: from, schema: { type: string, format: date-time } }
   *       - { in: query, name: to, schema: { type: string, format: date-time } }
   *     responses:
   *       200:
   *         description: Paginated audit logs
   *       403:
   *         description: Missing AUDIT_VIEW permission
   *       422:
   *         description: Invalid filters
   * /admin/audit-logs/{id}:
   *   get:
   *     summary: One audit log entry
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
   *     responses:
   *       200:
   *         description: Audit log
   *       403:
   *         description: Missing AUDIT_VIEW permission
   *       404:
   *         description: Audit log not found
   */
  router.get('/audit-logs', permit(PermissionCode.AUDIT_VIEW), validate({ query: auditListQuerySchema }), controller.list);
  router.get(
    '/audit-logs/:id',
    permit(PermissionCode.AUDIT_VIEW),
    validate({ params: auditIdParamSchema }),
    controller.getById,
  );

  return router;
}
