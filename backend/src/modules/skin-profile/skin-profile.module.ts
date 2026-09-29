import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { SkinProfileController } from './skin-profile.controller.js';
import { SkinProfileRepository } from './skin-profile.repository.js';
import { createSkinProfileRoutes } from './skin-profile.routes.js';
import { SkinProfileService } from './skin-profile.service.js';

export interface SkinProfileModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
}

export interface SkinProfileModule {
  router: Router;
  service: SkinProfileService;
  repository: SkinProfileRepository;
  controller: SkinProfileController;
}

/**
 * Initializes and wires the Skin Profile Feature Module.
 */
export function createSkinProfileModule({
  database,
  authMiddleware,
}: SkinProfileModuleDependencies): SkinProfileModule {
  const repository = new SkinProfileRepository(database);
  const service = new SkinProfileService(repository);
  const controller = new SkinProfileController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createSkinProfileRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
