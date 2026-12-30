import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import { CatalogRepository } from '../catalog/catalog.repository.js';
import { CatalogService } from '../catalog/catalog.service.js';
import type { FeatureFlags } from '../features/features.js';
import type { JobQueue } from '../jobs/job-queue.js';
import { ProductIntelligenceRepository } from '../product-intelligence/product-intelligence.repository.js';
import { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import { SkinProfileContextService } from '../skin-profile/skin-profile-context.service.js';
import { SkinProfileRepository } from '../skin-profile/skin-profile.repository.js';
import type { CountEvent } from '../skin-intelligence/counters.js';
import type { RoutineService } from '../skin-routine/routine.service.js';
import { BehaviourService } from './behaviour.js';
import { CandidatesRepository } from './candidates.repository.js';
import { RecommendationContexts } from './recommendation-context.js';
import { ruleBasedRecommendationProvider } from './recommendation.engine.js';
import { RecommendationSettingsService } from './recommendation-settings.js';
import { RecommendationsAdminService } from './recommendations.admin.js';
import { createRecommendationsController } from './recommendations.controller.js';
import { RecommendationsRepository } from './recommendations.repository.js';
import { createRecommendationsRoutes } from './recommendations.routes.js';
import { RecommendationsService } from './recommendations.service.js';
import type { RecommendationProvider } from './recommendations.types.js';
import { RecommendationRefreshService } from './refresh.service.js';
import { SectionsService } from './sections.service.js';

export interface RecommendationsModuleDependencies {
  database: PrismaClient;
  auditService: AuditService;
  jobs: JobQueue;
  features: FeatureFlags;
  /** Signs the context of a section. */
  secret: string;
  /** Null leaves out the routine sections. */
  routines: Pick<RoutineService, 'getCurrent' | 'getAlternatives'> | null;
  authMiddleware?: RequestHandler;
  /** Anonymous daily totals of how sections are answered. */
  count?: CountEvent;
  /** Ranking of the older `GET /recommendations`; defaults to the rule-based engine. */
  provider?: RecommendationProvider;
}

export interface RecommendationsModule {
  router: Router;
  admin: RecommendationsAdminService;
  behaviour: BehaviourService;
  refresh: RecommendationRefreshService;
  settings: RecommendationSettingsService;
}

/**
 * Recommendations use the catalogue, product intelligence, the skin profile and routines, always through their services.
 * None of those depend on recommendations.
 */
export function createRecommendationsModule({ database, auditService, jobs, features, secret, routines, authMiddleware, provider, count }: RecommendationsModuleDependencies): RecommendationsModule {
  const profiles = new SkinProfileContextService(database, new SkinProfileRepository(database));
  const intelligence = new ProductIntelligenceService(new ProductIntelligenceRepository(database), auditService);
  const settings = new RecommendationSettingsService(new SettingsRepository(database), auditService);
  const candidates = new CandidatesRepository(database);
  const contexts = new RecommendationContexts(secret);
  const behaviour = new BehaviourService(database, contexts, features.personalizedRecommendations);
  const sections = new SectionsService(candidates, behaviour, settings, profiles, intelligence, new CatalogService(new CatalogRepository(database)), routines, contexts, features, undefined, count);
  const refresh = new RecommendationRefreshService(database, settings, jobs);
  const service = new RecommendationsService(new RecommendationsRepository(database), provider ?? ruleBasedRecommendationProvider, profiles, intelligence, candidates);
  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  return {
    router: createRecommendationsRoutes(createRecommendationsController(service, sections, behaviour), auth, features.personalizedRecommendations),
    admin: new RecommendationsAdminService(database, settings, sections, refresh, features, auditService),
    behaviour,
    refresh,
    settings,
  };
}
