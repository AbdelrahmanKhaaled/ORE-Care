import type { PrismaClient } from '../../database/prisma.js';
import { AuditRepository } from './audit.repository.js';
import { AuditService } from './audit.service.js';

export interface AuditModule {
  repository: AuditRepository;
  service: AuditService;
}

export function createAuditModule(database: PrismaClient): AuditModule {
  const repository = new AuditRepository(database);
  const service = new AuditService(repository);
  return { repository, service };
}
