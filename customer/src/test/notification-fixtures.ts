import type { CustomerNotification, NotificationPage } from "@/types/notification";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const ORDER_ID = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
export const PRODUCT_ID = "0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a77";

export function notification(overrides: Partial<CustomerNotification> = {}): CustomerNotification {
  return {
    id: "n-1",
    type: "ORDER_STATUS",
    title: "Your order is on the way",
    message: "Your order ORE-1001 is out for delivery.",
    data: { orderId: ORDER_ID, orderNumber: "ORE-1001", status: "OUT_FOR_DELIVERY", deepLink: `/orders/${ORDER_ID}` },
    isRead: false,
    readAt: null,
    createdAt: minutesAgo(15),
    ...overrides,
  };
}

/** An unread order update, a read offer from yesterday and an unread review update without a usable link. */
export function sampleNotifications(): CustomerNotification[] {
  return [
    notification(),
    notification({
      id: "n-2",
      type: "SYSTEM",
      title: "Your review is published",
      message: "Your product review is now visible to other customers.",
      data: { reviewId: "r-1", productId: PRODUCT_ID, status: "PUBLISHED", deepLink: `/products/${PRODUCT_ID}` },
      createdAt: minutesAgo(90),
    }),
    notification({
      id: "n-3",
      type: "PROMOTION",
      title: "Flash sale on sunscreen",
      message: "20% off sun care tonight.",
      data: { promoCode: "SUN20" },
      isRead: true,
      readAt: minutesAgo(60),
      createdAt: minutesAgo(60 * 24 + 30),
    }),
  ];
}

export function notificationPage(items: CustomerNotification[], pagination: Partial<NotificationPage["pagination"]> = {}): NotificationPage {
  return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages: items.length > 0 ? 1 : 0, ...pagination } };
}
