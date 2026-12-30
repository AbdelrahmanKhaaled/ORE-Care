import { formatOrderDate, formatOrderDateTime } from "@/features/orders/lib/orders";
import { RECOMMENDATIONS_PATH } from "@/features/recommendations/lib/recommendations";
import { ROUTINE_PATH } from "@/features/skin-routine/lib/routine";
import { isApiError } from "@/types/api-error";
import type { CustomerNotification, NotificationType } from "@/types/notification";

export const NOTIFICATIONS_PATH = "/account/notifications";
export const NOTIFICATIONS_PAGE_SIZE = 20;

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  ORDER_STATUS: "Order update",
  PROMOTION: "Offer",
  ROUTINE: "Routine reminder",
  SYSTEM: "Account update",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

/** Customer pages a notification may open; anything else is shown without a link. */
const STATIC_ROUTES = new Set(["/orders", "/wishlist", "/cart", "/account", "/account/skin-profile", "/account/skin-analysis", ROUTINE_PATH, RECOMMENDATIONS_PATH]);

function stringField(data: CustomerNotification["data"], key: string): string | null {
  const value = data?.[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/**
 * Turns a backend deep link into a customer route, or null. Product pages are opened by slug,
 * so an id-based product link (sent with review updates) would be dead and is dropped.
 */
export function customerRouteFor(deepLink: string): string | null {
  if (STATIC_ROUTES.has(deepLink)) return deepLink;
  const [, section, id, ...rest] = deepLink.split("/");
  if (rest.length > 0 || !id || !SEGMENT.test(id)) return null;
  if (section === "orders") return `/orders/${id}`;
  if (section === "products" && !UUID.test(id)) return `/products/${id}`;
  return null;
}

/** Where opening the notification takes the customer: its deep link, or the order it is about. */
export function notificationHref(notification: CustomerNotification): string | null {
  const deepLink = stringField(notification.data, "deepLink");
  if (deepLink) return customerRouteFor(deepLink);
  const orderId = stringField(notification.data, "orderId");
  if (notification.type === "ORDER_STATUS" && orderId && UUID.test(orderId)) return `/orders/${orderId}`;
  if (notification.type === "ROUTINE") return ROUTINE_PATH;
  return null;
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

const DAY_MS = 86_400_000;

/** "Today", "Yesterday", then the date, as in the app. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / DAY_MS);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return formatOrderDate(iso);
}

export interface NotificationGroup {
  label: string;
  items: CustomerNotification[];
}

/** Consecutive notifications from the same day, keeping the backend's newest-first order. */
export function groupByDay(items: CustomerNotification[], now: Date = new Date()): NotificationGroup[] {
  const groups: NotificationGroup[] = [];
  for (const item of items) {
    const label = dayLabel(item.createdAt, now);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/** "Just now", "15 minutes ago", "3 hours ago", then the full date and time. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  return formatOrderDateTime(iso);
}

/** A failed read update, in words a shopper can act on. */
export function notificationActionError(error: unknown): string {
  if (isApiError(error) && error.status === 0) return "We couldn't reach ORÈ CARE. Check your connection and try again.";
  return "We couldn't update your notifications. Please try again.";
}
