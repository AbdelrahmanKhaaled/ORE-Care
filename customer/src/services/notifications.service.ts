import { api, unwrap } from "@/services/api";
import type { CustomerNotification, NotificationFilter, NotificationPage } from "@/types/notification";

/** `GET /notifications`: newest first. */
export async function listNotifications(params: { page: number; limit: number; filter: NotificationFilter }): Promise<NotificationPage> {
  const response = await api.get("/notifications", {
    params: { page: params.page, limit: params.limit, ...(params.filter === "unread" && { unread: "true" }) },
  });
  return unwrap<NotificationPage>(response.data);
}

/** `GET /notifications/unread-count` */
export async function getUnreadNotificationCount(): Promise<number> {
  const response = await api.get("/notifications/unread-count");
  return unwrap<{ unreadCount: number }>(response.data).unreadCount;
}

/** `PATCH /notifications/:id/read` (idempotent). */
export async function markNotificationRead(id: string): Promise<CustomerNotification> {
  const response = await api.patch(`/notifications/${encodeURIComponent(id)}/read`);
  return unwrap<CustomerNotification>(response.data);
}

/** `PATCH /notifications/read-all` */
export async function markAllNotificationsRead(): Promise<number> {
  const response = await api.patch("/notifications/read-all");
  return unwrap<{ updatedCount: number }>(response.data).updatedCount;
}
