import type { Prisma } from '../../generated/prisma/client.js';

/** Who performed the action. Always built server-side from the authenticated request. */
export interface AuditActorContext {
  adminId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditLogInput extends AuditActorContext {
  action: string;
  module: string;
  entityType?: string | null;
  entityId?: string | null;
  oldValue?: Prisma.InputJsonValue | null;
  newValue?: Prisma.InputJsonValue | null;
}

export interface AuditActorSummary {
  id: string;
  fullName: string;
  email: string | null;
  role: string;
}

export interface AuditLogResponse {
  id: string;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  /** Null when the acting account was deleted. */
  actor: AuditActorSummary | null;
  oldValue: Prisma.JsonValue;
  newValue: Prisma.JsonValue;
  changes: Prisma.JsonValue;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface PaginatedAuditLogsResponse {
  items: AuditLogResponse[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
