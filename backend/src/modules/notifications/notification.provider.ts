import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';
import { logger } from '../../common/utils/logger.js';

/** A stored notification handed to a delivery channel (push, email, SMS, ...). */
export interface OutgoingNotification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Prisma.JsonValue | null;
}

export interface NotificationDeliveryResult {
  provider: string;
  delivered: boolean;
  /** Provider-side message id when available. */
  externalId?: string;
}

export interface NotificationProvider {
  readonly name: string;
  send(notification: OutgoingNotification): Promise<NotificationDeliveryResult>;
}

/**
 * Default provider: simulates delivery without calling any external service.
 */
export class MockNotificationProvider implements NotificationProvider {
  readonly name = 'mock';

  async send(notification: OutgoingNotification): Promise<NotificationDeliveryResult> {
    logger.debug(`[notifications:mock] ${notification.type} -> user ${notification.userId}: ${notification.title}`);
    return { provider: this.name, delivered: true, externalId: `mock-${notification.id}` };
  }
}
