import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { CouponsRepository } from '../coupons/coupons.repository.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { InventoryRepository } from '../inventory/inventory.repository.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CartController } from './cart.controller.js';
import { CartRepository } from './cart.repository.js';
import { createCartRoutes } from './cart.routes.js';
import { CartService } from './cart.service.js';

export interface CartModuleDependencies {
  database: PrismaClient;
  inventoryService?: InventoryService;
  couponsService?: CouponsService;
  authMiddleware?: RequestHandler;
  /** Clock for the product-addition timestamp; tests pass a fixed one. */
  now?: () => Date;
  /** See `CartService`. */
  onLineAdded?: (userId: string, productId: string, lineId: string) => void;
}

export interface CartModule {
  router: Router;
  service: CartService;
  repository: CartRepository;
  controller: CartController;
}

/**
 * Initializes and wires the Cart Feature Module.
 */
export function createCartModule({
  database,
  inventoryService,
  couponsService,
  authMiddleware,
  now,
  onLineAdded,
}: CartModuleDependencies): CartModule {
  const repository = new CartRepository(database);
  const inventory = inventoryService ?? new InventoryService(new InventoryRepository(database));
  const coupons = couponsService ?? new CouponsService(new CouponsRepository(database));
  const service = new CartService(repository, inventory, coupons, now, onLineAdded);
  const controller = new CartController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createCartRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
