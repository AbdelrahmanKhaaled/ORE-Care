import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { SkinAnalysisController } from './skin-analysis.controller.js';
import { mockSkinAnalyzerProvider } from './skin-analysis.mock-analyzer.js';
import { SkinAnalysisRepository } from './skin-analysis.repository.js';
import { createSkinAnalysisRoutes } from './skin-analysis.routes.js';
import { SkinAnalysisService } from './skin-analysis.service.js';
import type { SkinAnalyzer } from './skin-analysis.types.js';

export interface SkinAnalysisModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Defaults to the deterministic mock analyzer. */
  analyzer?: SkinAnalyzer;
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
  analyzer,
}: SkinAnalysisModuleDependencies): SkinAnalysisModule {
  const repository = new SkinAnalysisRepository(database);
  const service = new SkinAnalysisService(repository, analyzer ?? mockSkinAnalyzerProvider);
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
