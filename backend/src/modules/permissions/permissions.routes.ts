import { Router, type RequestHandler } from 'express';

import { requireRole } from '../../common/middlewares/role.middleware.js';
import { validate } from '../../common/middlewares/validation.middleware.js';
import { idParamSchema } from '../admin/admin.validation.js';
import { PermissionCode } from './permissions.catalog.js';
import type { PermissionsController } from './permissions.controller.js';
import { createAdminSchema, updateAdminPermissionsSchema } from './permissions.validation.js';

export function createPermissionsRoutes(
  controller: PermissionsController,
  permit: (permissionCode: string) => RequestHandler,
): Router {
  const router = Router();

  router.get('/permissions', permit(PermissionCode.USERS_VIEW), controller.listCatalog);

  // Any ADMIN or SUPER_ADMIN (enforced by the admin router) may read their own effective permissions.
  router.get('/me/permissions', controller.getMyPermissions);

  router.post(
    '/users/admins',
    requireRole('SUPER_ADMIN'),
    validate({ body: createAdminSchema }),
    controller.createAdmin,
  );

  router.get(
    '/users/:id/permissions',
    permit(PermissionCode.USERS_VIEW),
    validate({ params: idParamSchema }),
    controller.getAdminPermissions,
  );

  router.patch(
    '/users/:id/permissions',
    requireRole('SUPER_ADMIN'),
    validate({ params: idParamSchema, body: updateAdminPermissionsSchema }),
    controller.updateAdminPermissions,
  );

  return router;
}
