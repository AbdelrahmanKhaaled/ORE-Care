import { v5 as uuidv5 } from 'uuid';

import type { Prisma } from '../../generated/prisma/client.js';
import type { CreateNotificationInput } from './notifications.types.js';

/** Fixed namespace for event-derived notification ids. Changing it breaks deduplication of past events. */
const NOTIFICATION_EVENT_NAMESPACE = '6f1c2a4e-8b7d-4c3e-9a51-0d2e7f4b9c13';

export type NotificationEventName =
  | 'ORDER_CREATED'
  | 'ORDER_CONFIRMED'
  | 'ORDER_PREPARING'
  | 'ORDER_OUT_FOR_DELIVERY'
  | 'ORDER_DELIVERED'
  | 'ORDER_CANCELLED'
  | 'ORDER_READY_FOR_PICKUP'
  | 'ORDER_PICKED_UP'
  | 'RETURN_APPROVED'
  | 'RETURN_REJECTED'
  | 'RETURN_RECEIVED'
  | 'REFUND_PAYOUT_DETAILS_NEEDED'
  | 'REFUND_SUCCEEDED'
  | 'REFUND_REQUEST_RECEIVED'
  | 'REFUND_REQUEST_APPROVED'
  | 'REFUND_REQUEST_REJECTED'
  | 'REFUND_REQUEST_PROCESSING'
  | 'REFUND_REQUEST_REFUNDED'
  | 'REFUND_REQUEST_FAILED'
  | 'REFUND_REQUEST_UNKNOWN'
  | 'ORDER_EXPECTED_DELIVERY'
  | 'ORDER_DELIVERY_POSTPONED'
  | 'ORDER_COMPLETED'
  | 'EXCHANGE_REQUEST_RECEIVED'
  | 'EXCHANGE_REQUEST_APPROVED'
  | 'EXCHANGE_REQUEST_REJECTED'
  | 'EXCHANGE_COMPLETED'
  | 'CANCELLATION_REQUEST_RECEIVED'
  | 'CANCELLATION_REQUEST_APPROVED'
  | 'CANCELLATION_REQUEST_REJECTED'
  | 'RETURN_ITEMS_INSPECTED'
  | 'REVIEW_PUBLISHED'
  | 'REVIEW_HIDDEN'
  | 'ROUTINE_REMINDER';

/** Deterministic idempotency key: event type + entity id + recipient. */
export function notificationEventKey(event: NotificationEventName, entityId: string, userId: string): string {
  return `${event}:${entityId}:${userId}`;
}

/**
 * Notification primary key derived from the event key, so a repeated event collides on
 * the primary key instead of creating a second row.
 */
export function notificationIdFromEventKey(eventKey: string): string {
  return uuidv5(eventKey, NOTIFICATION_EVENT_NAMESPACE);
}

/** Fire-and-forget notification sink injected into business modules. Must never throw. */
export interface NotificationPublisher {
  notifySafely(input: CreateNotificationInput): Promise<void>;
  /** Strict variant (throws on failure): used by durable outbox jobs so a failed notification is retried, never lost. */
  notify?(input: CreateNotificationInput, guard?: NotificationGuard): Promise<unknown>;
}

/** Decides inside the storing transaction whether the notification may still be sent. */
export type NotificationGuard = (tx: Prisma.TransactionClient) => Promise<boolean>;
