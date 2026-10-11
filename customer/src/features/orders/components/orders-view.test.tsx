import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { OrderPage, OrderScope, OrderSummary } from "@/types/order";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/orders" }));

const orderService = { getOrders: vi.fn(), getOrder: vi.fn(), cancelOrder: vi.fn(), reviewOrder: vi.fn(), reorder: vi.fn() };
vi.mock("@/services/order.service", () => orderService);

const { OrdersView } = await import("@/features/orders/components/orders-view");

function summary(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: "order-1",
    orderNumber: "ORE-20261003-0001",
    status: "PENDING",
    currency: "SAR",
    itemCount: 2,
    totalAmount: 1210,
    paymentMethod: "CASH_ON_DELIVERY",
    paymentStatus: "PENDING",
    placedAt: "2026-10-03T10:00:00.000Z",
    itemPreviews: [
      { productName: "Hydrating Cleanser", imageUrl: "https://cdn.test/cleanser.jpg" },
      { productName: "Niacinamide Serum", imageUrl: null },
    ],
    ...overrides,
  };
}

function page(items: OrderSummary[], pageNumber = 1, totalPages = 1): OrderPage {
  return { items, pagination: { page: pageNumber, limit: 10, total: totalPages * 10 || items.length, totalPages } };
}

const byScope: Record<OrderScope, OrderPage> = { current: page([]), past: page([]) };

beforeEach(() => {
  Object.values(orderService).forEach((fn) => fn.mockReset());
  router.replace.mockReset();
  byScope.current = page([
    summary(),
    summary({
      id: "order-2",
      orderNumber: "ORE-20261003-0002",
      status: "OUT_FOR_DELIVERY",
      itemCount: 5,
      itemPreviews: [
        { productName: "Retinol Serum", imageUrl: null },
        { productName: "Sunscreen", imageUrl: null },
        { productName: "Toner", imageUrl: null },
      ],
    }),
  ]);
  byScope.past = page([summary({ id: "order-9", orderNumber: "ORE-20260901-0009", status: "DELIVERED", itemCount: 1 })]);
  orderService.getOrders.mockImplementation(async ({ scope }: { scope: OrderScope }) => byScope[scope]);
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("OrdersView", () => {
  it("lists current orders with number, status, date, thumbnails, total and a track action", async () => {
    renderWithClient(<OrdersView initialScope="current" />);
    expect(screen.getByRole("heading", { level: 1, name: "My orders" })).toBeTruthy();
    const first = await screen.findByRole("article", { name: "#ORE-20261003-0001" });
    expect(orderService.getOrders).toHaveBeenCalledWith({ scope: "current", page: 1, limit: 10 });

    const card = within(first);
    expect(card.getByText("Pending")).toBeTruthy();
    expect(card.getByText("Ordered on October 3, 2026")).toBeTruthy();
    expect(card.getByText("2 products total")).toBeTruthy();
    expect(card.getByText("1,210 SAR")).toBeTruthy();
    expect(within(card.getByRole("list", { name: "Products in this order" })).getAllByRole("listitem")).toHaveLength(2);
    expect(card.getByRole("img", { name: "Hydrating Cleanser" })).toBeTruthy();
    expect(card.getByRole("link", { name: "Track order #ORE-20261003-0001" }).getAttribute("href")).toBe("/orders/order-1");

    const second = within(screen.getByRole("article", { name: "#ORE-20261003-0002" }));
    expect(second.getByText("Out for delivery")).toBeTruthy();
    expect(second.getByText("+3")).toBeTruthy();
    expect(second.getByText("and 3 more products")).toBeTruthy();
    expect(second.getAllByRole("img")).toHaveLength(2);
  });

  it("switches to previous orders and keeps the tab in the URL", async () => {
    renderWithClient(<OrdersView initialScope="current" />);
    await screen.findByRole("article", { name: "#ORE-20261003-0001" });
    const pastTab = screen.getByRole("tab", { name: "Previous orders" });
    expect(pastTab.getAttribute("aria-selected")).toBe("false");

    fireEvent.click(pastTab);
    expect(pastTab.getAttribute("aria-selected")).toBe("true");
    expect(router.replace).toHaveBeenCalledWith("/orders?tab=past", { scroll: false });
    const card = await screen.findByRole("article", { name: "#ORE-20260901-0009" });
    expect(orderService.getOrders).toHaveBeenCalledWith({ scope: "past", page: 1, limit: 10 });
    expect(within(card).getByText("Delivered")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "View order #ORE-20260901-0009" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "#ORE-20261003-0001" })).toBeNull();
  });

  it("offers a one-tap reorder on previous orders only", async () => {
    orderService.reorder.mockResolvedValue({
      cart: { id: "cart-1", items: [], summary: { totalItems: 1, totalPrice: 500, couponDiscount: 0, total: 500 }, coupon: null },
      items: [
        { orderItemId: "oi-0", productName: "Hydrating Cleanser", sizeLabel: null, status: "ADDED", requestedQuantity: 1, addedQuantity: 1, previousUnitPrice: 500, currentUnitPrice: 500 },
      ],
      priceChangedCount: 0,
    });
    renderWithClient(<OrdersView initialScope="current" />);
    await screen.findByRole("article", { name: "#ORE-20261003-0001" });
    expect(screen.queryByRole("button", { name: /^Reorder/ })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Previous orders" }));
    const card = within(await screen.findByRole("article", { name: "#ORE-20260901-0009" }));
    fireEvent.click(card.getByRole("button", { name: "Reorder #ORE-20260901-0009" }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/cart"));
    expect(orderService.reorder).toHaveBeenCalledWith("order-9");
  });

  it("supports arrow-key navigation between tabs", async () => {
    renderWithClient(<OrdersView initialScope="past" />);
    await screen.findByRole("article", { name: "#ORE-20260901-0009" });
    const pastTab = screen.getByRole("tab", { name: "Previous orders" });
    const currentTab = screen.getByRole("tab", { name: "Current orders" });
    expect(pastTab.getAttribute("tabindex")).toBe("0");
    expect(currentTab.getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(pastTab, { key: "ArrowLeft" });
    expect(currentTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(currentTab);
    expect(router.replace).toHaveBeenCalledWith("/orders", { scroll: false });
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe("orders-tab-current");
  });

  it("shows an empty current state that points to previous orders", async () => {
    byScope.current = page([]);
    renderWithClient(<OrdersView initialScope="current" />);
    expect(await screen.findByRole("heading", { name: "No orders on the way" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start shopping" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See previous orders" }));
    expect(await screen.findByRole("article", { name: "#ORE-20260901-0009" })).toBeTruthy();
  });

  it("shows an empty previous state", async () => {
    byScope.past = page([]);
    renderWithClient(<OrdersView initialScope="past" />);
    expect(await screen.findByRole("heading", { name: "No previous orders yet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Explore products" })).toBeTruthy();
  });

  it("shows a skeleton while loading, then an error with retry", async () => {
    orderService.getOrders.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<OrdersView initialScope="current" />);
    expect(screen.getByRole("tabpanel").getAttribute("aria-busy")).toBe("true");
    expect(await screen.findByRole("heading", { name: "Your orders didn't load" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("article", { name: "#ORE-20261003-0001" })).toBeTruthy();
  });

  it("paginates when the backend reports more pages", async () => {
    orderService.getOrders.mockImplementation(async ({ page: pageNumber }: { page: number }) =>
      page([summary({ id: `order-p${pageNumber}`, orderNumber: `ORE-PAGE-${pageNumber}` })], pageNumber, 2),
    );
    renderWithClient(<OrdersView initialScope="current" />);
    await screen.findByRole("article", { name: "#ORE-PAGE-1" });
    const nav = within(screen.getByRole("navigation", { name: "Orders pages" }));
    expect(nav.getByText("Page 1 of 2")).toBeTruthy();
    expect((nav.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(nav.getByRole("button", { name: "Next" }));
    expect(await screen.findByRole("article", { name: "#ORE-PAGE-2" })).toBeTruthy();
    expect(orderService.getOrders).toHaveBeenLastCalledWith({ scope: "current", page: 2, limit: 10 });
    await waitFor(() => expect((nav.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true));
  });
});
