import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { ORDER_ID, notification, notificationPage, sampleNotifications } from "@/test/notification-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { CustomerNotification, NotificationPage } from "@/types/notification";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account/notifications" }));

const service = {
  listNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
};
vi.mock("@/services/notifications.service", () => service);

const { NotificationsView } = await import("@/features/notifications/components/notifications-view");
const { default: NotificationsPage } = await import("@/app/(site)/account/notifications/page");

/** An in-memory inbox behind the mocked service, so reads persist across refetches. */
function inbox(initial: CustomerNotification[]) {
  let items = initial.map((item) => ({ ...item }));
  service.listNotifications.mockImplementation(async ({ filter }: { filter: string }) =>
    notificationPage(filter === "unread" ? items.filter((item) => !item.isRead) : items),
  );
  service.getUnreadNotificationCount.mockImplementation(async () => items.filter((item) => !item.isRead).length);
  service.markNotificationRead.mockImplementation(async (id: string) => {
    items = items.map((item) => (item.id === id ? { ...item, isRead: true, readAt: new Date().toISOString() } : item));
    return items.find((item) => item.id === id);
  });
  service.markAllNotificationsRead.mockImplementation(async () => {
    const count = items.filter((item) => !item.isRead).length;
    items = items.map((item) => ({ ...item, isRead: true, readAt: item.readAt ?? new Date().toISOString() }));
    return count;
  });
}

const article = (title: string) => screen.getByRole("article", { name: new RegExp(title) });

beforeEach(() => {
  Object.values(service).forEach((fn) => fn.mockReset());
  Object.values(router).forEach((fn) => fn.mockReset());
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("NotificationsView", () => {
  it("shows a loading state until the notifications arrive", async () => {
    let resolve: (page: NotificationPage) => void = () => {};
    service.listNotifications.mockImplementation(() => new Promise((done) => (resolve = done)));
    service.getUnreadNotificationCount.mockResolvedValue(0);
    renderWithClient(<NotificationsView />);

    expect(screen.getByRole("status", { name: "Loading your notifications" })).toBeTruthy();
    expect(screen.getByRole("tabpanel").getAttribute("aria-busy")).toBe("true");
    resolve(notificationPage([notification()]));
    expect(await screen.findByRole("heading", { level: 3, name: /Your order is on the way/ })).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading your notifications" })).toBeNull();
  });

  it("lists real notifications grouped by day, newest first, with type, time and unread state", async () => {
    inbox(sampleNotifications());
    renderWithClient(<NotificationsView />);

    const today = await screen.findByRole("region", { name: "Today" });
    const yesterday = screen.getByRole("region", { name: "Yesterday" });
    expect(within(today).getAllByRole("article").map((item) => item.getAttribute("aria-labelledby"))).toEqual([
      "notification-n-1-title",
      "notification-n-2-title",
    ]);
    expect(within(yesterday).getAllByRole("article")).toHaveLength(1);

    const order = article("Your order is on the way");
    expect(within(order).getByText("Order update")).toBeTruthy();
    expect(within(order).getByText("Your order ORE-1001 is out for delivery.")).toBeTruthy();
    expect(within(order).getByText("15 minutes ago").getAttribute("dateTime")).toBeTruthy();
    expect(within(order).getByRole("heading", { name: "Unread: Your order is on the way" })).toBeTruthy();
    expect(within(order).getByRole("button", { name: "Mark “Your order is on the way” as read" })).toBeTruthy();

    const offer = article("Flash sale on sunscreen");
    expect(within(offer).getByText("Offer")).toBeTruthy();
    expect(within(offer).getByRole("heading", { name: "Flash sale on sunscreen" })).toBeTruthy();
    expect(within(offer).queryByRole("button", { name: /Mark/ })).toBeNull();

    expect(screen.getByRole("tab", { name: /Unread/ }).textContent).toContain("2");
  });

  it("links to existing customer pages only", async () => {
    inbox(sampleNotifications());
    renderWithClient(<NotificationsView />);

    const link = await screen.findByRole("link", { name: "Unread: Your order is on the way" });
    expect(link.getAttribute("href")).toBe(`/orders/${ORDER_ID}`);
    // The review update links to the product by id, which has no customer page.
    expect(within(article("Your review is published")).queryByRole("link")).toBeNull();
    expect(within(article("Flash sale on sunscreen")).queryByRole("link")).toBeNull();
  });

  it("marks a notification read when it is opened", async () => {
    inbox(sampleNotifications());
    const { client } = renderWithClient(<NotificationsView />);

    fireEvent.click(await screen.findByRole("link", { name: "Unread: Your order is on the way" }));
    await waitFor(() => expect(service.markNotificationRead).toHaveBeenCalledWith("n-1"));
    await waitFor(() => expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBe(1));
  });

  it("does not mark an already read notification again when opened", async () => {
    inbox([notification({ isRead: true, readAt: new Date().toISOString() })]);
    renderWithClient(<NotificationsView />);
    fireEvent.click(await screen.findByRole("link", { name: "Your order is on the way" }));
    expect(service.markNotificationRead).not.toHaveBeenCalled();
  });

  it("marks one notification read, updates the unread count and announces it", async () => {
    inbox(sampleNotifications());
    const { client } = renderWithClient(<NotificationsView />);

    fireEvent.click(await screen.findByRole("button", { name: "Mark “Your order is on the way” as read" }));
    expect(await screen.findByText("“Your order is on the way” marked as read.")).toBeTruthy();
    expect(service.markNotificationRead).toHaveBeenCalledTimes(1);
    expect(within(article("Your order is on the way")).getByRole("heading", { name: "Your order is on the way" })).toBeTruthy();
    expect(within(article("Your order is on the way")).queryByRole("button", { name: /Mark/ })).toBeNull();
    await waitFor(() => expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBe(1));
    expect(screen.getByRole("tab", { name: /Unread/ }).textContent).toContain("1");
    await waitFor(() => expect(document.activeElement?.id).toBe("notification-n-1"));
  });

  it("marks all notifications read and hides the action", async () => {
    inbox(sampleNotifications());
    const { client } = renderWithClient(<NotificationsView />);

    fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("All notifications marked as read.")).toBeTruthy();
    expect(service.markAllNotificationsRead).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull());
    expect(screen.queryByRole("button", { name: /^Mark “/ })).toBeNull();
    expect(client.getQueryData(queryKeys.customer.unreadNotifications())).toBe(0);
  });

  it("restores the unread state and explains when marking fails", async () => {
    inbox(sampleNotifications());
    service.markNotificationRead.mockRejectedValueOnce(new ApiError("Notification not found", 404));
    renderWithClient(<NotificationsView />);

    fireEvent.click(await screen.findByRole("button", { name: "Mark “Your order is on the way” as read" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("We couldn't update your notifications. Please try again.");
    expect(alert.textContent).not.toContain("Notification not found");
    expect(await screen.findByRole("button", { name: "Mark “Your order is on the way” as read" })).toBeTruthy();
  });

  it("shows only unread notifications in the Unread tab, then the caught-up state", async () => {
    inbox(sampleNotifications());
    renderWithClient(<NotificationsView />);

    fireEvent.click(await screen.findByRole("tab", { name: /Unread/ }));
    await waitFor(() => expect(service.listNotifications).toHaveBeenLastCalledWith({ page: 1, limit: 20, filter: "unread" }));
    await waitFor(() => expect(screen.queryByText("Flash sale on sunscreen")).toBeNull());
    expect(screen.getAllByRole("article")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByRole("heading", { name: "You're all caught up" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all notifications" }));
    expect(await screen.findByText("Flash sale on sunscreen")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /All/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("switches tabs with the arrow keys", async () => {
    inbox(sampleNotifications());
    renderWithClient(<NotificationsView />);
    const all = await screen.findByRole("tab", { name: /All/ });
    fireEvent.keyDown(all, { key: "ArrowRight" });
    const unread = screen.getByRole("tab", { name: /Unread/ });
    expect(unread.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(unread);
  });

  it("shows an empty state without notifications", async () => {
    inbox([]);
    renderWithClient(<NotificationsView />);
    expect(await screen.findByRole("heading", { name: "No notifications yet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start shopping" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
  });

  it("offers a retry when the notifications fail to load", async () => {
    inbox(sampleNotifications());
    service.listNotifications.mockRejectedValueOnce(new ApiError("Internal server error", 500));
    renderWithClient(<NotificationsView />);

    expect(await screen.findByRole("heading", { name: "Your notifications didn't load" })).toBeTruthy();
    expect(screen.queryByText("Internal server error")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Your order is on the way")).toBeTruthy();
  });

  it("pages through notifications", async () => {
    const pageOne = notificationPage([notification()], { total: 21, totalPages: 2 });
    const pageTwo = notificationPage([notification({ id: "n-21", title: "Order confirmed" })], { page: 2, total: 21, totalPages: 2 });
    service.listNotifications.mockImplementation(async ({ page }: { page: number }) => (page === 1 ? pageOne : pageTwo));
    service.getUnreadNotificationCount.mockResolvedValue(2);
    renderWithClient(<NotificationsView />);

    const pages = await screen.findByRole("navigation", { name: "Notification pages" });
    expect(within(pages).getByText("Page 1 of 2")).toBeTruthy();
    fireEvent.click(within(pages).getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Order confirmed")).toBeTruthy();
    expect(service.listNotifications).toHaveBeenLastCalledWith({ page: 2, limit: 20, filter: "all" });
  });

  it("never requests notifications for a guest and sends them to sign in", async () => {
    useAuthStore.setState({ status: "anonymous", user: null, accessToken: null });
    renderWithClient(<NotificationsPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/login?next=%2Faccount%2Fnotifications"));
    expect(service.listNotifications).not.toHaveBeenCalled();
    expect(service.getUnreadNotificationCount).not.toHaveBeenCalled();
  });
});
