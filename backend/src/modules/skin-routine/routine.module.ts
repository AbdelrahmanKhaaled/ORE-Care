import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { AuditService } from '../audit/audit.service.js';
import type { CartService } from '../cart/cart.service.js';
import type { JobQueue } from '../jobs/job-queue.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import { ProductIntelligenceRepository } from '../product-intelligence/product-intelligence.repository.js';
import { ProductIntelligenceService } from '../product-intelligence/product-intelligence.service.js';
import { SkinProfileContextService } from '../skin-profile/skin-profile-context.service.js';
import { SkinProfileRepository } from '../skin-profile/skin-profile.repository.js';
import { SettingsRepository } from '../settings/settings.repository.js';
import type { CountEvent } from '../skin-intelligence/counters.js';
import { RoutineSettingsService } from './routine-settings.js';
import { RoutineAdminService } from './routine.admin.js';
import { createRoutineController } from './routine.controller.js';
import { RoutinePlanner } from './routine-planner.js';
import { RoutineRepository } from './routine.repository.js';
import { createRoutineRoutes } from './routine.routes.js';
import { RoutineService } from './routine.service.js';

export interface RoutineModuleDependencies {
  database: PrismaClient;
  cartService: CartService;
  auditService: AuditService;
  jobs: JobQueue;
  notifications: NotificationPublisher;
  authMiddleware?: RequestHandler;
  /** False until the owner releases the feature: every customer endpoint except deletion is refused and no reminder is sent. */
  released: boolean;
  /** Anonymous daily totals of what is asked for and what comes out. */
  count?: CountEvent;
}

/** Skin routines. They never read recommendations; the recommendations module may show what a routine says. */
export function createRoutineModule({ database, cartService, auditService, jobs, notifications, authMiddleware, released, count }: RoutineModuleDependencies): { router: Router; service: RoutineService } {
  const repository = new RoutineRepository(database);
  const planner = createPlanner(database, repository, auditService);
  const profiles = new SkinProfileContextService(database, new SkinProfileRepository(database));
  const service = new RoutineService(repository, planner, profiles, cartService, jobs, notifications, released, undefined, new RoutineSettingsService(new SettingsRepository(database)), count);
  return { router: createRoutineRoutes(createRoutineController(service), authMiddleware ?? createAuthMiddleware({ prisma: database }), released), service };
}

const createPlanner = (database: PrismaClient, repository: RoutineRepository, auditService: AuditService) =>
  new RoutinePlanner(repository, new ProductIntelligenceService(new ProductIntelligenceRepository(database), auditService));

export function createRoutineAdminService(database: PrismaClient, auditService: AuditService): RoutineAdminService {
  const repository = new RoutineRepository(database);
  return new RoutineAdminService(repository, createPlanner(database, repository, auditService), auditService, new RoutineSettingsService(new SettingsRepository(database), auditService));
}
