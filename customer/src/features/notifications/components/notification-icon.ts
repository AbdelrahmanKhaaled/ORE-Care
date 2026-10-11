import { Bell, CalendarClock, Package, PackageCheck, PackageX, Star, Tag, Truck, type LucideIcon } from "lucide-react";

import type { CustomerNotification } from "@/types/notification";

export type NotificationIconKey = CustomerNotification["type"] | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED" | "REVIEW";

export const NOTIFICATION_ICONS: Record<NotificationIconKey, LucideIcon> = {
  ORDER_STATUS: Package,
  PROMOTION: Tag,
  ROUTINE: CalendarClock,
  SYSTEM: Bell,
  OUT_FOR_DELIVERY: Truck,
  DELIVERED: PackageCheck,
  CANCELLED: PackageX,
  REVIEW: Star,
};

/** Backend `OrderStatus` values with their own icon. */
const ORDER_STATUS_KEYS = new Set<NotificationIconKey>(["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]);

/** The icon for a notification: its type, refined by the order status or review it is about. */
export function notificationIconKey(notification: CustomerNotification): NotificationIconKey {
  const data = notification.data ?? {};
  if (notification.type === "ORDER_STATUS" && ORDER_STATUS_KEYS.has(data.status as NotificationIconKey)) {
    return data.status as NotificationIconKey;
  }
  if (notification.type === "SYSTEM" && typeof data.reviewId === "string") return "REVIEW";
  return notification.type in NOTIFICATION_ICONS ? notification.type : "SYSTEM";
}
