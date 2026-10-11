import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { NotificationPublisher } from '../notifications/notification-events.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsRepository } from './reviews.repository.js';
import { createProductReviewsRoutes, createReviewsRoutes } from './reviews.routes.js';
import { ReviewsService } from './reviews.service.js';

export interface ReviewsModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Review-owner notifications for moderation events; omitted means no notifications. */
  notifications?: NotificationPublisher;
}

export interface ReviewsModule {
  /** Customer routes, mounted at `/reviews`. */
  router: Router;
  /** Public product review routes, mounted at `/products`. */
  productRouter: Router;
  service: ReviewsService;
  repository: ReviewsRepository;
  controller: ReviewsController;
}

/**
 * Initializes and wires the Reviews & Ratings Feature Module.
 */
export function createReviewsModule({
  database,
  authMiddleware,
  notifications,
}: ReviewsModuleDependencies): ReviewsModule {
  const repository = new ReviewsRepository(database);
  const service = new ReviewsService(repository, notifications);
  const controller = new ReviewsController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });

  return {
    router: createReviewsRoutes(controller, auth),
    productRouter: createProductReviewsRoutes(controller),
    service,
    repository,
    controller,
  };
}
