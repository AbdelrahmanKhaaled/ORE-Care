import type { Request } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import type { AuditActorContext, AuditLogInput } from './audit.types.js';

/** An audit event without its actor; callers add the context of the authenticated request. */
export type AuditEntry = Omit<AuditLogInput, keyof AuditActorContext>;

/**
 * The actor always comes from the verified token, never from the request body. The IP is
 * `req.ip`, which honours `trust proxy`; a raw X-Forwarded-For header is client-controlled.
 */
export function auditContextFromRequest(req: Request): AuditActorContext {
  if (!req.user) {
    throw AppError.unauthorized('Authentication required');
  }
  const userAgent = req.headers['user-agent'];
  return {
    adminId: req.user.id,
    ipAddress: (req.ip || '').slice(0, 45) || null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
  };
}
