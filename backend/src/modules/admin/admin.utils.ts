import type { Request } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import type { UserRole } from '../../generated/prisma/enums.js';
import type { AuditActorContext } from '../audit/audit.types.js';
import type { AdminActor, PaginationMeta } from './admin.types.js';

export function toSkipTake(query: { page: number; limit: number }): { skip: number; take: number } {
  return { skip: (query.page - 1) * query.limit, take: query.limit };
}

export function toPagination(query: { page: number; limit: number }, total: number): PaginationMeta {
  return { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) };
}

export function requireActor(req: Request): AdminActor {
  if (!req.user) {
    throw AppError.unauthorized('Authentication required');
  }
  return { id: req.user.id, role: req.user.role as UserRole };
}

export function requestAudit(req: Request): AuditActorContext {
  const actor = requireActor(req);
  const forwarded = req.headers['x-forwarded-for'];
  const headerIp = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]?.trim();
  const userAgent = req.headers['user-agent'];
  return {
    adminId: actor.id,
    ipAddress: (headerIp || req.ip || '').slice(0, 45) || null,
    userAgent: typeof userAgent === 'string' ? userAgent.slice(0, 500) : null,
  };
}

/**
 * Builds a URL slug from latin characters. Returns an empty string when the input
 * has none (e.g. an Arabic-only name), in which case callers must require a slug.
 */
export function slugify(value: string, maxLength: number): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

export function resolveSlug(explicit: string | undefined, name: string, maxLength: number): string {
  const slug = explicit ?? slugify(name, maxLength);
  if (!slug) {
    throw AppError.badRequest('A slug is required when the name has no latin characters');
  }
  return slug;
}

export function toNumber(value: { toString(): string } | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}

export function toNullableNumber(value: { toString(): string } | number | null | undefined): number | null {
  return value === null || value === undefined ? null : Number(value);
}
