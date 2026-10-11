/** Backend `NotificationType`. */
export type NotificationType = "ORDER_STATUS" | "PROMOTION" | "ROUTINE" | "SYSTEM";

/** `GET /notifications` item. `data` is the free-form payload the sender attached, e.g. `{ orderId, deepLink }`. */
export interface CustomerNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, unknown> | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  items: CustomerNotification[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

/** All notifications, or unread only (`?unread=true`). */
export type NotificationFilter = "all" | "unread";
