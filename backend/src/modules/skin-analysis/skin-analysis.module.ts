import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { SkinAnalysisController } from './skin-analysis.controller.js';
import { SkinAnalysisRepository } from './skin-analysis.repository.js';
import { createSkinAnalysisRoutes } from './skin-analysis.routes.js';
import { SkinAnalysisService } from './skin-analysis.service.js';

export interface SkinAnalysisModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
}

export interface SkinAnalysisModule {
  router: Router;
  service: SkinAnalysisService;
  repository: SkinAnalysisRepository;
  controller: SkinAnalysisController;
}

/**
 * Initializes and wires the Skin Analysis Feature Module.
 */
export function createSkinAnalysisModule({
  database,
  authMiddleware,
}: SkinAnalysisModuleDependencies): SkinAnalysisModule {
  const repository = new SkinAnalysisRepository(database);
  const service = new SkinAnalysisService(repository);
  const controller = new SkinAnalysisController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createSkinAnalysisRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
