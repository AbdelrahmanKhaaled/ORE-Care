import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { QuestionnaireRepository } from '../skin-questionnaire/questionnaire.repository.js';
import { QuestionnaireService } from '../skin-questionnaire/questionnaire.service.js';
import { OwnedProductsService } from './owned-products.service.js';
import { QuestionnaireAnswersService } from './questionnaire-answers.service.js';
import { SkinPrivacyService } from './skin-privacy.service.js';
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
  const questionnaire = new QuestionnaireService(new QuestionnaireRepository(database));
  const controller = new SkinProfileController(
    service,
    questionnaire,
    new QuestionnaireAnswersService(repository, questionnaire, service),
    new OwnedProductsService(database),
    new SkinPrivacyService(database),
  );

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createSkinProfileRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
