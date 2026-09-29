import type { RequestHandler } from 'express';

import { AppError } from '../errors/AppError.js';
import type { PermissionsRepository } from '../../modules/permissions/permissions.repository.js';

/**
 * Database permission guard. Must run after `authenticate` and before validation.
 *
 * SUPER_ADMIN is allowed immediately and never reads admin_permissions.
 * CUSTOMER (and any non-admin role) is rejected.
 * ADMIN is allowed only when the permission code is assigned to that user.
 */
export function requirePermission(repository: PermissionsRepository, permissionCode: string): RequestHandler {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        throw AppError.unauthorized('Authentication required');
      }

      if (req.user.role === 'SUPER_ADMIN') {
        next();
        return;
      }

      if (req.user.role !== 'ADMIN') {
        throw AppError.forbidden('You do not have permission to access this resource');
      }

      const allowed = await repository.adminHasPermission(req.user.id, permissionCode);
      if (!allowed) {
        throw AppError.forbidden('You do not have permission to access this resource');
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createPermissionGuard(
  repository: PermissionsRepository,
): (permissionCode: string) => RequestHandler {
  return (permissionCode: string) => requirePermission(repository, permissionCode);
}
