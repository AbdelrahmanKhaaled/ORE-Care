import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { IntelligenceLibraryService } from './intelligence-library.service.js';
import { ProductIntelligenceController } from './product-intelligence.controller.js';
import { ProductIntelligenceRepository } from './product-intelligence.repository.js';
import { ProductIntelligenceService } from './product-intelligence.service.js';

export function createProductIntelligenceModule({ database, auditService }: { database: PrismaClient; auditService: AuditService }) {
  const repository = new ProductIntelligenceRepository(database);
  const service = new ProductIntelligenceService(repository, auditService);
  const library = new IntelligenceLibraryService(repository, service, auditService);
  return { service, library, controller: new ProductIntelligenceController(service, library) };
}
