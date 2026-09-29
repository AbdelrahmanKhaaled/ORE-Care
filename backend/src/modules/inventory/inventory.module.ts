import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { InventoryController } from './inventory.controller.js';
import { InventoryRepository } from './inventory.repository.js';
import { createInventoryRoutes } from './inventory.routes.js';
import { InventoryService } from './inventory.service.js';

export interface InventoryModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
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
}: InventoryModuleDependencies): InventoryModule {
  const repository = new InventoryRepository(database);
  const service = new InventoryService(repository);
  const controller = new InventoryController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createInventoryRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
