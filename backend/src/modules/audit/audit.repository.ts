import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { AuditLogInput, AuditLogListItem } from './audit.types.js';

const auditSelect = {
  id: true,
  adminId: true,
  action: true,
  module: true,
  entityType: true,
  entityId: true,
  oldValue: true,
  newValue: true,
  changes: true,
  ipAddress: true,
  userAgent: true,
  createdAt: true,
  admin: { select: { id: true, fullName: true, email: true, role: true } },
} satisfies Prisma.AdminAuditLogSelect;

export interface AuditListFilters {
  skip: number;
  take: number;
  module?: string;
  action?: string;
}

export class AuditRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: AuditLogInput): Promise<void> {
    await this.prisma.adminAuditLog.create({
      data: {
        id: generateUuidV7(),
        admin: { connect: { id: input.adminId } },
        action: input.action,
        module: input.module,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        ...(input.oldValue != null && { oldValue: input.oldValue }),
        ...(input.newValue != null && { newValue: input.newValue }),
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
      },
      select: { id: true },
    });
  }

  async list(filters: AuditListFilters): Promise<{ items: AuditLogListItem[]; total: number }> {
    const where: Prisma.AdminAuditLogWhereInput = {
      ...(filters.module && { module: filters.module }),
      ...(filters.action && { action: filters.action }),
    };

    const [items, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: filters.skip,
        take: filters.take,
        select: auditSelect,
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return { items, total };
  }
}
