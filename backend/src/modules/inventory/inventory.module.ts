import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import { createPermissionGuard } from '../../common/middlewares/permission.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { createAuditModule } from '../audit/audit.module.js';
import type { AuditService } from '../audit/audit.service.js';
import { PermissionsRepository } from '../permissions/permissions.repository.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryRepository } from './inventory.repository.js';
import { createInventoryRoutes } from './inventory.routes.js';
import { InventoryService } from './inventory.service.js';

export interface InventoryModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  auditService?: AuditService;
}

export interface InventoryModule {
  router: Router;
  service: InventoryService;
  repository: InventoryRepository;
  controller: InventoryController;
}

/**
 * Initializes and wires the Inventory Feature Module.
 */
export function createInventoryModule({
  database,
  authMiddleware,
  auditService,
}: InventoryModuleDependencies): InventoryModule {
  const repository = new InventoryRepository(database);
  const service = new InventoryService(repository);
  const controller = new InventoryController(service, auditService ?? createAuditModule(database).service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const permit = createPermissionGuard(new PermissionsRepository(database));
  const router = createInventoryRoutes(controller, auth, permit);

  return {
    router,
    service,
    repository,
    controller,
  };
}
