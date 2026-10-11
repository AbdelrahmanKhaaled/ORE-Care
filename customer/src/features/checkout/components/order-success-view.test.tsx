import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { orderDetail } from "@/test/checkout-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";

const orderService = { previewOrder: vi.fn(), placeOrder: vi.fn(), getOrder: vi.fn() };
vi.mock("@/services/order.service", () => orderService);

const { OrderSuccessView } = await import("@/features/checkout/components/order-success-view");

beforeEach(() => {
  Object.values(orderService).forEach((fn) => fn.mockReset());
  orderService.getOrder.mockResolvedValue(orderDetail({ notes: "Call on arrival" }));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("OrderSuccessView", () => {
  it("confirms the order with its number, total, payment and delivery address", async () => {
    renderWithClient(<OrderSuccessView orderId="order-1" />);
    expect(screen.getByRole("status", { name: "Loading your order" })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 1, name: "Order placed successfully!" })).toBeTruthy();
    expect(orderService.getOrder).toHaveBeenCalledWith("order-1");
    expect(screen.getByTestId("order-number").textContent).toBe("#ORE-20261003-0001");
    expect(screen.getByText("Awaiting confirmation")).toBeTruthy();
    expect(screen.getByText("1,210 SAR")).toBeTruthy();
    expect(screen.getByText("Cash on delivery")).toBeTruthy();
    expect(screen.getByText("Abbas El Akkad, Building 15, Floor 3, Apt 7")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Continue shopping" }).getAttribute("href")).toBe("/categories");
  });

  it("reveals the ordered items from View order", async () => {
    renderWithClient(<OrderSuccessView orderId="order-1" />);
    const toggle = await screen.findByRole("button", { name: /View order/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const details = within(screen.getByRole("region", { name: "Order details" }));
    expect(details.getByText("Hydrating Cleanser")).toBeTruthy();
    expect(details.getByText("CeraVe · 236 ml · Qty 2")).toBeTruthy();
    expect(details.getByText("860 SAR")).toBeTruthy();
    expect(details.getByText("Free")).toBeTruthy();
    expect(details.getByText("Notes: Call on arrival")).toBeTruthy();
  });

  it("explains when the order can't be found", async () => {
    orderService.getOrder.mockRejectedValue(new ApiError("Order not found", 404));
    renderWithClient(<OrderSuccessView orderId="missing" />);
    expect(await screen.findByRole("heading", { name: "We couldn't find this order" })).toBeTruthy();
    expect(orderService.getOrder).toHaveBeenCalledTimes(1);
  });

  it("offers a retry when the order fails to load", async () => {
    orderService.getOrder.mockRejectedValueOnce(new ApiError("down", 500)).mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<OrderSuccessView orderId="order-1" />);
    expect(await screen.findByRole("heading", { name: "Your order details didn't load" }, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Order placed successfully!" })).toBeTruthy();
  });
});
