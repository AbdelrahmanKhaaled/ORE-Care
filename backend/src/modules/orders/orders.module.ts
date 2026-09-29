import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersRepository } from './orders.repository.js';
import { createOrdersRoutes } from './orders.routes.js';
import { OrdersService } from './orders.service.js';

export interface OrdersModuleDependencies {
  database: PrismaClient;
  inventoryService?: InventoryService;
  authMiddleware?: RequestHandler;
}

export interface OrdersModule {
  router: Router;
  service: OrdersService;
  repository: OrdersRepository;
  controller: OrdersController;
}

/**
 * Initializes and wires the Orders Feature Module.
 */
export function createOrdersModule({
  database,
  inventoryService,
  authMiddleware,
}: OrdersModuleDependencies): OrdersModule {
  const repository = new OrdersRepository(database);
  const inventory = inventoryService ?? new InventoryService(new InventoryRepository(database));
  const service = new OrdersService(repository, inventory);
  const controller = new OrdersController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createOrdersRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
