import type { RequestHandler } from 'express';

import { AppError } from '../errors/AppError.js';
import type { PermissionsRepository } from '../../modules/permissions/permissions.repository.js';

/**
 * Database permission guard. Must run after `authenticate` and before validation.
 *
 * SUPER_ADMIN is allowed immediately and never reads admin_permissions.
 * CUSTOMER (and any non-admin role) is rejected.
 * ADMIN is allowed only when the permission code is assigned to that user.
 * A list of codes allows the ADMIN when any one of them is assigned.
 */
export function requirePermission(
  repository: PermissionsRepository,
  permissionCode: string | readonly string[],
): RequestHandler {
  const codes = typeof permissionCode === 'string' ? [permissionCode] : permissionCode;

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

      let allowed = false;
      for (const code of codes) {
        if (await repository.adminHasPermission(req.user.id, code)) {
          allowed = true;
          break;
        }
      }
      if (!allowed) {
        throw AppError.forbidden('You do not have permission to access this resource');
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export type PermissionGuard = (permissionCode: string | readonly string[]) => RequestHandler;

export function createPermissionGuard(repository: PermissionsRepository): PermissionGuard {
  return (permissionCode) => requirePermission(repository, permissionCode);
}
