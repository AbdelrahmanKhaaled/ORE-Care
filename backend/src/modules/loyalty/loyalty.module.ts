import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { AdminLoyaltyController, LoyaltyController } from './loyalty.controller.js';
import { LoyaltyRepository } from './loyalty.repository.js';
import { createLoyaltyRoutes } from './loyalty.routes.js';
import { LoyaltyService } from './loyalty.service.js';

export interface LoyaltyModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
}

export interface LoyaltyModule {
  router: Router;
  service: LoyaltyService;
  repository: LoyaltyRepository;
  controller: LoyaltyController;
  adminController: AdminLoyaltyController;
}

export function createLoyaltyModule({ database, authMiddleware }: LoyaltyModuleDependencies): LoyaltyModule {
  const repository = new LoyaltyRepository(database);
  const service = new LoyaltyService(repository);
  const controller = new LoyaltyController(service);
  const adminController = new AdminLoyaltyController(service);
  const router = createLoyaltyRoutes(controller, authMiddleware ?? createAuthMiddleware({ prisma: database }));

  return { router, service, repository, controller, adminController };
}
