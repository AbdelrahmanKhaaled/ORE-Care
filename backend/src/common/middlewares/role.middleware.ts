import type { RequestHandler } from 'express';

import { AppError } from '../errors/AppError.js';
import type { UserRole } from '../../generated/prisma/enums.js';

/**
 * Authorization guard middleware that restricts route access to specified roles.
 * Must be preceded by `authenticate` middleware.
 *
 * @example
 * router.get('/admin/stats', authenticate, requireRole('ADMIN', 'SUPER_ADMIN'), controller.getStats);
 */
export function requireRole(...allowedRoles: (UserRole | string)[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      return next(AppError.unauthorized('Authentication required'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(AppError.forbidden('You do not have permission to access this resource'));
    }

    next();
  };
}

export const authorize = requireRole;
