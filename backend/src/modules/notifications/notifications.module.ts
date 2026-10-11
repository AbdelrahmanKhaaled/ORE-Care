import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { MockNotificationProvider, type NotificationProvider } from './notification.provider.js';
import type { NotificationRealtimeChannel } from './notification-realtime.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { createNotificationsRoutes } from './notifications.routes.js';
import { NotificationsService } from './notifications.service.js';

export interface NotificationsModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Delivery channels; defaults to a single mock provider. */
  providers?: NotificationProvider[];
  /** Live updates to connected devices; omitted means no realtime push. */
  realtime?: NotificationRealtimeChannel;
}

export interface NotificationsModule {
  router: Router;
  service: NotificationsService;
  repository: NotificationsRepository;
  controller: NotificationsController;
}

/**
 * Initializes and wires the Notifications Feature Module.
 */
export function createNotificationsModule({
  database,
  authMiddleware,
  providers,
  realtime,
}: NotificationsModuleDependencies): NotificationsModule {
  const repository = new NotificationsRepository(database);
  const service = new NotificationsService(repository, providers ?? [new MockNotificationProvider()], realtime);
  const controller = new NotificationsController(service);

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createNotificationsRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
  };
}
