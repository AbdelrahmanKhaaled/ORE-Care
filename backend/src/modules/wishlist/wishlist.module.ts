import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { WishlistController } from './wishlist.controller.js';
import { WishlistRepository } from './wishlist.repository.js';
import { createWishlistRoutes } from './wishlist.routes.js';
import { WishlistService } from './wishlist.service.js';

export interface WishlistModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
}

export interface WishlistModule {
  router: Router;
  service: WishlistService;
  repository: WishlistRepository;
  controller: WishlistController;
}

/**
 * Initializes and wires the Wishlist Feature Module.
 */
export function createWishlistModule({
  database,
  authMiddleware,
}: WishlistModuleDependencies): WishlistModule {
  const repository = new WishlistRepository(database);
  const service = new WishlistService(repository);
  const controller = new WishlistController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createWishlistRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
