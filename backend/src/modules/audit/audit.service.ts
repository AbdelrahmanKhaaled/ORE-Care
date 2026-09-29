import type { AuditListQueryInput } from '../permissions/permissions.validation.js';
import type { AuditRepository } from './audit.repository.js';
import type { AuditLogInput, AuditLogListItem } from './audit.types.js';

export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  async log(input: AuditLogInput): Promise<void> {
    await this.auditRepository.create(input);
  }

  async list(query: AuditListQueryInput): Promise<{
    items: AuditLogListItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const skip = (query.page - 1) * query.limit;
    const { items, total } = await this.auditRepository.list({
      skip,
      take: query.limit,
      module: query.module,
      action: query.action,
    });
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }
}
