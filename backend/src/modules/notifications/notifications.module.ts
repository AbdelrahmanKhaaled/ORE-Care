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
import { NotificationsService, type PushOutbox } from './notifications.service.js';
import { JobType, type JobQueue } from '../jobs/job-queue.js';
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
  /**
   * Durable job queue. When given (the application always passes it), every push goes through a PUSH_DELIVERY job: delivered
   * immediately after the notification is stored, retried on transient FCM failures, and recovered after a restart.
   */
  jobs?: JobQueue;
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
  jobs,
}: NotificationsModuleDependencies): NotificationsModule {
  const repository = new NotificationsRepository(database);
  const deviceTokens = new DeviceTokensRepository(database);
  const push = pushConfig.messaging
    ? new FirebaseNotificationService(deviceTokens, pushConfig.messaging)
    : FirebaseNotificationService.fromConfig(pushConfig.serviceAccountPath, deviceTokens);

  const pushProvider = !providers && push.enabled
    ? new PushNotificationProvider(push, { awaitDelivery: pushConfig.awaitDelivery ?? false })
    : null;
  // With the durable queue the push provider is driven by PUSH_DELIVERY jobs instead of being called inline.
  const durablePush = pushProvider && jobs ? pushProvider : null;
  const outbox: PushOutbox | undefined = durablePush && jobs
    ? {
        async schedule(notificationId) {
          const key = `push:${notificationId}`;
          await jobs.enqueue(JobType.PUSH_DELIVERY, key, { notificationId }, { maxAttempts: 6 });
          // awaitDelivery (tests, scripts): run the job inline; otherwise hand it to a worker right away.
          if (pushConfig.awaitDelivery) await jobs.runByDedupeKey(key);
          else jobs.kick(key);
        },
      }
    : undefined;
  const service = new NotificationsService(
    repository,
    providers ?? (pushProvider ? (durablePush ? [] : [pushProvider]) : [new MockNotificationProvider()]),
    realtime,
    outbox,
    durablePush ?? undefined,
  );
  if (durablePush && jobs) {
    jobs.register(JobType.PUSH_DELIVERY, async (job) => {
      const { notificationId } = job.payload as { notificationId: string };
      const outgoing = await service.getOutgoing(notificationId);
      if (!outgoing) return { kind: 'done', result: { skipped: 'NOTIFICATION_NOT_FOUND' } };
      const result = await durablePush.deliverStrict(outgoing);
      return { kind: 'done', result };
    });
  }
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
