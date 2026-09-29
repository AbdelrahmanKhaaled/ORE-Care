import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { ruleBasedRecommendationProvider } from './recommendation.engine.js';
import { RecommendationsController } from './recommendations.controller.js';
import { RecommendationsRepository } from './recommendations.repository.js';
import { createRecommendationsRoutes } from './recommendations.routes.js';
import { RecommendationsService } from './recommendations.service.js';
import type { RecommendationProvider } from './recommendations.types.js';

export interface RecommendationsModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Defaults to the rule-based engine. */
  provider?: RecommendationProvider;
}

export interface RecommendationsModule {
  router: Router;
  service: RecommendationsService;
  repository: RecommendationsRepository;
  controller: RecommendationsController;
}

/**
 * Initializes and wires the Recommendations Feature Module.
 */
export function createRecommendationsModule({
  database,
  authMiddleware,
  provider,
}: RecommendationsModuleDependencies): RecommendationsModule {
  const repository = new RecommendationsRepository(database);
  const service = new RecommendationsService(repository, provider ?? ruleBasedRecommendationProvider);
  const controller = new RecommendationsController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createRecommendationsRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
