import { type Request, type Response, Router } from 'express';

import { getValidated, validate } from '../../common/middlewares/validation.middleware.js';
import type { PermissionGuard } from '../../common/middlewares/permission.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import { PermissionCode } from '../permissions/permissions.catalog.js';
import type { AccountDeletionService } from './account-deletion.service.js';
import {
  type ApproveDeletionInput,
  approveDeletionBodySchema,
  type DeletionRequestIdParam,
  type DeletionRequestListQuery,
  deletionRequestIdParamSchema,
  deletionRequestListQuerySchema,
  type RejectDeletionInput,
  rejectDeletionBodySchema,
} from './account-deletion.validation.js';

export class AdminAccountDeletionController {
  constructor(private readonly service: AccountDeletionService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<DeletionRequestListQuery>(req, 'query');
    sendSuccess(res, await this.service.list(query, auditContextFromRequest(req)), 'Account deletion requests retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<DeletionRequestIdParam>(req, 'params');
    sendSuccess(res, await this.service.getById(id, auditContextFromRequest(req)), 'Account deletion request retrieved successfully', 200);
  };

  approve = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<DeletionRequestIdParam>(req, 'params');
    const body = getValidated<ApproveDeletionInput>(req, 'body');
    sendSuccess(res, await this.service.approve(id, body.note ?? null, auditContextFromRequest(req)), 'Account deleted and request completed', 200);
  };

  reject = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<DeletionRequestIdParam>(req, 'params');
    const body = getValidated<RejectDeletionInput>(req, 'body');
    sendSuccess(res, await this.service.reject(id, body.reason, auditContextFromRequest(req)), 'Account deletion request rejected', 200);
  };
}

/**
 * Mounted by the admin router (already behind authentication and requireRole('ADMIN','SUPER_ADMIN')) at
 * /admin/account-deletion-requests. Viewing needs USERS_VIEW; approving or rejecting needs USERS_DELETE
 * ("Remove user accounts"). No permission was added.
 */
export function createAdminAccountDeletionRoutes(controller: AdminAccountDeletionController, permit: PermissionGuard): Router {
  const router = Router();

  /**
   * @openapi
   * /admin/account-deletion-requests:
   *   get:
   *     summary: List account deletion requests
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: query, name: status, schema: { type: string, enum: [PENDING, BLOCKED_BY_ACTIVE_ORDERS, APPROVED, CANCELLED, COMPLETED, REJECTED] } }
   *       - { in: query, name: page, schema: { type: integer, minimum: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 100 } }
   *     responses:
   *       200:
   *         description: Paginated requests
   */
  router.get('/', permit(PermissionCode.USERS_VIEW), validate({ query: deletionRequestListQuerySchema }), controller.list);

  /**
   * @openapi
   * /admin/account-deletion-requests/{id}:
   *   get:
   *     summary: Account deletion request detail (customer, blocking orders, resolution)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: The request
   *       404:
   *         description: Not found
   */
  router.get('/:id', permit(PermissionCode.USERS_VIEW), validate({ params: deletionRequestIdParamSchema }), controller.getById);

  /**
   * @openapi
   * /admin/account-deletion-requests/{id}/approve:
   *   post:
   *     summary: Approve a PENDING request; the account is deleted and the request completed atomically
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Account deleted
   *       409:
   *         description: Blocking orders exist or the request is not PENDING
   */
  router.post(
    '/:id/approve',
    permit(PermissionCode.USERS_DELETE),
    validate({ params: deletionRequestIdParamSchema, body: approveDeletionBodySchema }),
    controller.approve,
  );

  /**
   * @openapi
   * /admin/account-deletion-requests/{id}/reject:
   *   post:
   *     summary: Reject a PENDING or BLOCKED request (reason required)
   *     tags: [Admin]
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Request rejected
   *       409:
   *         description: The request is already resolved
   */
  router.post(
    '/:id/reject',
    permit(PermissionCode.USERS_DELETE),
    validate({ params: deletionRequestIdParamSchema, body: rejectDeletionBodySchema }),
    controller.reject,
  );

  return router;
}
