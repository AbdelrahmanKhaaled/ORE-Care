import type { Prisma } from '../../generated/prisma/client.js';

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

export interface AuditLogListItem {
  id: string;
  adminId: string | null;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  oldValue: Prisma.JsonValue | null;
  newValue: Prisma.JsonValue | null;
  changes: Prisma.JsonValue | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  admin: { id: string; fullName: string; email: string | null; role: string } | null;
}
