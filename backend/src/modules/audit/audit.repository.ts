import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { AuditLogInput } from './audit.types.js';

export type AuditDbClient = PrismaClient | Prisma.TransactionClient;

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

export type AuditLogRecord = Prisma.AdminAuditLogGetPayload<{ select: typeof auditSelect }>;

export interface AuditListFilters {
  skip: number;
  take: number;
  search?: string;
  module?: string;
  area?: 'SKIN_INTELLIGENCE';
  action?: string;
  actorId?: string;
  from?: Date;
  to?: Date;
}

/** Settings and reports are recorded under modules they share with the rest of the shop, so those are named one by one. */
const AREAS: Record<NonNullable<AuditListFilters['area']>, Prisma.AdminAuditLogWhereInput> = {
  SKIN_INTELLIGENCE: {
    OR: [
      { module: { in: ['PRODUCT_INTELLIGENCE', 'SKIN_PROFILES'] } },
      { action: { in: ['RECOMMENDATION_SETTINGS_UPDATED', 'ROUTINE_SETTINGS_UPDATED', 'RECOMMENDATION_REFRESH_REQUESTED', 'INTELLIGENCE_JOB_RETRIED', 'INTELLIGENCE_REPORT_EXPORTED'] } },
    ],
  },
};

export class AuditRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(input: AuditLogInput, db: AuditDbClient = this.prisma): Promise<void> {
    await db.adminAuditLog.create({
      data: {
        id: generateUuidV7(),
        admin: { connect: { id: input.adminId } },
        action: input.action,
        module: input.module,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        ...(input.oldValue !== undefined && input.oldValue !== null && { oldValue: input.oldValue }),
        ...(input.newValue !== undefined && input.newValue !== null && { newValue: input.newValue }),
        ipAddress: input.ipAddress ? input.ipAddress.slice(0, 45) : null,
        userAgent: input.userAgent ? input.userAgent.slice(0, 500) : null,
      },
      select: { id: true },
    });
  }

  async list(filters: AuditListFilters): Promise<{ items: AuditLogRecord[]; total: number }> {
    const where = buildWhere(filters);

    const [items, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: filters.skip,
        take: filters.take,
        select: auditSelect,
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return { items, total };
  }

  async findById(id: string): Promise<AuditLogRecord | null> {
    return this.prisma.adminAuditLog.findUnique({ where: { id }, select: auditSelect });
  }
}

function buildWhere(filters: AuditListFilters): Prisma.AdminAuditLogWhereInput {
  const createdAt: Prisma.DateTimeFilter = {
    ...(filters.from && { gte: filters.from }),
    ...(filters.to && { lte: filters.to }),
  };
  const search = filters.search;

  return {
    ...(filters.module && { module: filters.module }),
    ...(filters.area && { AND: [AREAS[filters.area]] }),
    ...(filters.action && { action: filters.action }),
    ...(filters.actorId && { adminId: filters.actorId }),
    ...((filters.from || filters.to) && { createdAt }),
    ...(search && {
      OR: [
        { action: { contains: search } },
        { module: { contains: search } },
        { entityType: { contains: search } },
        { entityId: { startsWith: search } },
        { admin: { is: { fullName: { contains: search } } } },
        { admin: { is: { email: { contains: search } } } },
      ],
    }),
  };
}
