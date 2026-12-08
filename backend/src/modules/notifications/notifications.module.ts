import type { RequestHandler, Router } from 'express';

import { createAuthMiddleware } from '../../common/middlewares/auth.middleware.js';
import type { PrismaClient } from '../../database/prisma.js';
import { DeviceTokensRepository } from './device-tokens.repository.js';
import { DeviceTokensService } from './device-tokens.service.js';
import { type FcmMessagingClient, FirebaseNotificationService } from './firebase-notification.service.js';
import { MockNotificationProvider, type NotificationProvider } from './notification.provider.js';
import type { NotificationRealtimeChannel } from './notification-realtime.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { createNotificationsRoutes } from './notifications.routes.js';
import { NotificationsService } from './notifications.service.js';
import { PushNotificationProvider } from './push-notification.provider.js';

export interface PushNotificationsConfig {
  /** FIREBASE_SERVICE_ACCOUNT_PATH; unset = push disabled. */
  serviceAccountPath?: string;
  /** Replaces Firebase Admin (tests): pushes go to this client instead of FCM. */
  messaging?: FcmMessagingClient;
  /** Wait for the FCM result inside `notify()` instead of pushing in the background (tests). */
  awaitDelivery?: boolean;
}

export interface NotificationsModuleDependencies {
  database: PrismaClient;
  authMiddleware?: RequestHandler;
  /** Delivery channels; defaults to FCM push when Firebase is configured, otherwise a single mock provider. */
  providers?: NotificationProvider[];
  /** Live updates to connected devices; omitted means no realtime push. */
  realtime?: NotificationRealtimeChannel;
  push?: PushNotificationsConfig;
}

export interface NotificationsModule {
  router: Router;
  service: NotificationsService;
  repository: NotificationsRepository;
  controller: NotificationsController;
  deviceTokens: DeviceTokensRepository;
  /** Reusable FCM sender (order events, offers, future system notifications). */
  push: FirebaseNotificationService;
  /** Present when push is enabled and no custom providers were given. */
  pushProvider: PushNotificationProvider | null;
}

/**
 * Initializes and wires the Notifications Feature Module.
 */
export function createNotificationsModule({
  database,
  authMiddleware,
  providers,
  realtime,
  push: pushConfig = {},
}: NotificationsModuleDependencies): NotificationsModule {
  const repository = new NotificationsRepository(database);
  const deviceTokens = new DeviceTokensRepository(database);
  const push = pushConfig.messaging
    ? new FirebaseNotificationService(deviceTokens, pushConfig.messaging)
    : FirebaseNotificationService.fromConfig(pushConfig.serviceAccountPath, deviceTokens);

  const pushProvider = !providers && push.enabled
    ? new PushNotificationProvider(push, { awaitDelivery: pushConfig.awaitDelivery ?? false })
    : null;
  const service = new NotificationsService(
    repository,
    providers ?? (pushProvider ? [pushProvider] : [new MockNotificationProvider()]),
    realtime,
  );
  const controller = new NotificationsController(service, new DeviceTokensService(deviceTokens));

  const auth = authMiddleware ?? createAuthMiddleware({ prisma: database });
  const router = createNotificationsRoutes(controller, auth);

  return {
    router,
    service,
    repository,
    controller,
    deviceTokens,
    push,
    pushProvider,
  };
}
