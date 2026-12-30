import { AppError } from '../../common/errors/AppError.js';
import { logger } from '../../common/utils/logger.js';
import type { AuditLogRecord, AuditRepository } from './audit.repository.js';
import { sanitizeAuditValue } from './audit.sanitize.js';
import type { AuditLogInput, AuditLogResponse, PaginatedAuditLogsResponse } from './audit.types.js';
import type { AuditListQueryInput } from './audit.validation.js';

export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  /**
   * Records an admin action after it succeeded. Never throws: a failed audit write is
   * logged and must not turn a completed business operation into an error.
   */
  async log(input: AuditLogInput): Promise<void> {
    try {
      await this.auditRepository.create(sanitizeInput(input));
    } catch (error) {
      logger.error(`Failed to write audit log ${input.module}/${input.action}`, error);
    }
  }

  /**
   * Like `log`, but for sensitive reads where the access must not happen unrecorded: a failed audit write fails the request
   * (503) so the caller never discloses data it could not audit.
   */
  async logOrThrow(input: AuditLogInput): Promise<void> {
    try {
      await this.auditRepository.create(sanitizeInput(input));
    } catch (error) {
      logger.error(`Failed to write mandatory audit log ${input.module}/${input.action}`, error);
      throw AppError.serviceUnavailable('The access could not be audited, so it was refused');
    }
  }

  async list(query: AuditListQueryInput): Promise<PaginatedAuditLogsResponse> {
    const { items, total } = await this.auditRepository.list({
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      search: query.search,
      module: query.module,
      area: query.area,
      action: query.action,
      actorId: query.actor,
      from: query.from,
      to: query.to,
    });
    return {
      items: items.map(toAuditLogResponse),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getById(id: string): Promise<AuditLogResponse> {
    const record = await this.auditRepository.findById(id);
    if (!record) {
      throw AppError.notFound('Audit log not found');
    }
    return toAuditLogResponse(record);
  }
}

function sanitizeInput(input: AuditLogInput): AuditLogInput {
  return {
    ...input,
    oldValue: sanitizeAuditValue(input.oldValue),
    newValue: sanitizeAuditValue(input.newValue),
  };
}

function toAuditLogResponse(record: AuditLogRecord): AuditLogResponse {
  return {
    id: record.id,
    action: record.action,
    module: record.module,
    entityType: record.entityType,
    entityId: record.entityId,
    actor: record.admin
      ? { id: record.admin.id, fullName: record.admin.fullName, email: record.admin.email, role: record.admin.role }
      : null,
    oldValue: sanitizeAuditValue(record.oldValue),
    newValue: sanitizeAuditValue(record.newValue),
    changes: sanitizeAuditValue(record.changes),
    ipAddress: record.ipAddress,
    userAgent: record.userAgent,
    createdAt: record.createdAt,
  };
}
