import { describe, expect, it } from "vitest";

import { notificationIconKey } from "@/features/notifications/components/notification-icon";
import {
  customerRouteFor,
  dayLabel,
  groupByDay,
  notificationActionError,
  notificationHref,
  relativeTime,
} from "@/features/notifications/lib/notifications";
import { ORDER_ID, PRODUCT_ID, notification } from "@/test/notification-fixtures";
import { ApiError } from "@/types/api-error";

describe("notification deep links", () => {
  it("opens order links and existing customer pages", () => {
    expect(customerRouteFor(`/orders/${ORDER_ID}`)).toBe(`/orders/${ORDER_ID}`);
    expect(customerRouteFor("/products/cerave-foaming-facial-cleanser")).toBe("/products/cerave-foaming-facial-cleanser");
    expect(customerRouteFor("/account/skin-analysis")).toBe("/account/skin-analysis");
  });

  it("drops links that would be dead or unsafe", () => {
    expect(customerRouteFor(`/products/${PRODUCT_ID}`)).toBeNull();
    expect(customerRouteFor("/admin/orders")).toBeNull();
    expect(customerRouteFor("https://example.com/orders/1")).toBeNull();
    expect(customerRouteFor("//example.com")).toBeNull();
    expect(customerRouteFor("/orders/1/../../admin")).toBeNull();
    expect(customerRouteFor("javascript:alert(1)")).toBeNull();
  });

  it("uses the deep link, falling back to the order id of an order update", () => {
    expect(notificationHref(notification())).toBe(`/orders/${ORDER_ID}`);
    expect(notificationHref(notification({ data: { orderId: ORDER_ID, orderNumber: "ORE-1" } }))).toBe(`/orders/${ORDER_ID}`);
    expect(notificationHref(notification({ type: "PROMOTION", data: { promoCode: "SUN20" } }))).toBeNull();
    expect(notificationHref(notification({ data: null }))).toBeNull();
    expect(notificationHref(notification({ type: "SYSTEM", data: { productId: PRODUCT_ID, deepLink: `/products/${PRODUCT_ID}` } }))).toBeNull();
  });
});

describe("notification dates", () => {
  const now = new Date(2026, 9, 3, 15, 0);

  it("labels days like the app", () => {
    expect(dayLabel(new Date(2026, 9, 3, 1, 0).toISOString(), now)).toBe("Today");
    expect(dayLabel(new Date(2026, 9, 2, 23, 0).toISOString(), now)).toBe("Yesterday");
    expect(dayLabel(new Date(2026, 8, 28, 12, 0).toISOString(), now)).toBe("September 28, 2026");
  });

  it("groups consecutive days in the backend's order", () => {
    const items = [
      notification({ id: "a", createdAt: new Date(2026, 9, 3, 14, 0).toISOString() }),
      notification({ id: "b", createdAt: new Date(2026, 9, 3, 9, 0).toISOString() }),
      notification({ id: "c", createdAt: new Date(2026, 9, 2, 9, 0).toISOString() }),
    ];
    expect(groupByDay(items, now).map((group) => [group.label, group.items.map((item) => item.id)])).toEqual([
      ["Today", ["a", "b"]],
      ["Yesterday", ["c"]],
    ]);
  });

  it("shows relative times, then the date", () => {
    expect(relativeTime(new Date(2026, 9, 3, 14, 59, 30).toISOString(), now)).toBe("Just now");
    expect(relativeTime(new Date(2026, 9, 3, 14, 59).toISOString(), now)).toBe("1 minute ago");
    expect(relativeTime(new Date(2026, 9, 3, 14, 45).toISOString(), now)).toBe("15 minutes ago");
    expect(relativeTime(new Date(2026, 9, 3, 12, 0).toISOString(), now)).toBe("3 hours ago");
    expect(relativeTime(new Date(2026, 9, 1, 12, 0).toISOString(), now)).toMatch(/^Oct 1, 2026/);
  });
});

describe("notification icons and errors", () => {
  it("refines the icon by order status and review", () => {
    expect(notificationIconKey(notification())).toBe("OUT_FOR_DELIVERY");
    expect(notificationIconKey(notification({ data: { status: "CONFIRMED" } }))).toBe("ORDER_STATUS");
    expect(notificationIconKey(notification({ type: "SYSTEM", data: { reviewId: "r-1" } }))).toBe("REVIEW");
    expect(notificationIconKey(notification({ type: "ROUTINE", data: null }))).toBe("ROUTINE");
  });

  it("never shows internal errors", () => {
    expect(notificationActionError(new ApiError("Notification not found", 404))).toBe("We couldn't update your notifications. Please try again.");
    expect(notificationActionError(new ApiError("Network Error", 0))).toMatch(/connection/);
  });
});
