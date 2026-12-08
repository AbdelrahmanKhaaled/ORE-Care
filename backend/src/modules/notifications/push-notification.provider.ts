import { logger } from '../../common/utils/logger.js';
import type { FirebaseNotificationService, PushData } from './firebase-notification.service.js';
import type { NotificationDeliveryResult, NotificationProvider, OutgoingNotification } from './notification.provider.js';

export interface PushNotificationProviderOptions {
  /**
   * false (default): the push runs in the background and `send()` returns at once, so the request or INBUCO
   * notification that triggered it never waits on Firebase. true: wait for the FCM result (tests, scripts).
   */
  awaitDelivery?: boolean;
}

/** Top-level string/number/boolean fields of the stored notification data (e.g. orderId, status). */
function flatData(data: OutgoingNotification['data']): PushData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  return Object.fromEntries(
    Object.entries(data).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value)),
  );
}

/**
 * Delivery channel that pushes each stored in-app notification to the recipient's registered devices.
 * It runs only for a newly stored notification: NotificationsService does not dispatch a repeated event key again,
 * so an order event processed twice does not push twice.
 */
export class PushNotificationProvider implements NotificationProvider {
  readonly name = 'fcm';
  private readonly inFlight = new Set<Promise<NotificationDeliveryResult>>();

  constructor(
    private readonly push: Pick<FirebaseNotificationService, 'sendToUser'>,
    private readonly options: PushNotificationProviderOptions = {},
  ) {}

  async send(notification: OutgoingNotification): Promise<NotificationDeliveryResult> {
    const task = this.deliver(notification);
    if (this.options.awaitDelivery) return task;

    this.inFlight.add(task);
    void task.finally(() => this.inFlight.delete(task));
    return { provider: this.name, delivered: true };
  }

  /** Resolves once every background push started so far has finished. */
  async whenIdle(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  private async deliver(notification: OutgoingNotification): Promise<NotificationDeliveryResult> {
    try {
      const result = await this.push.sendToUser(notification.userId, {
        title: notification.title,
        body: notification.message,
        data: { ...flatData(notification.data), notificationId: notification.id, type: notification.type },
      });
      return { provider: this.name, delivered: result.successCount > 0 };
    } catch {
      logger.warn(`Push for notification ${notification.id} failed`);
      return { provider: this.name, delivered: false };
    }
  }
}
