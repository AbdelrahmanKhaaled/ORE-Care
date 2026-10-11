import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { LoyaltySummary, LoyaltyTransaction, LoyaltyTransactionPage } from "@/types/loyalty";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/account/points" }));

const service = { getLoyaltySummary: vi.fn(), getLoyaltyTransactions: vi.fn() };
vi.mock("@/services/loyalty.service", () => service);

const { LoyaltyView } = await import("@/features/loyalty/components/loyalty-view");

const summary = (overrides: Partial<LoyaltySummary> = {}): LoyaltySummary => ({
  balance: 1250,
  balanceValue: 125,
  currency: "SAR",
  rates: { earnSpendAmount: 100, earnPoints: 20, pointValue: 0.1, pointsPerCurrencyUnit: 10 },
  ...overrides,
});

const transaction = (overrides: Partial<LoyaltyTransaction>): LoyaltyTransaction => ({
  id: "tx-1",
  type: "EARN",
  pointsDelta: 80,
  balanceAfter: 80,
  monetaryAmount: 400,
  description: "Order ORE-1 delivered",
  order: { id: "order-1", orderNumber: "ORE-20261004-0001" },
  reversedType: null,
  createdAt: "2026-10-04T10:00:00.000Z",
  ...overrides,
});

const page = (items: LoyaltyTransaction[], totalPages = 1): LoyaltyTransactionPage => ({
  items,
  pagination: { page: 1, limit: 20, total: items.length, totalPages },
});

beforeEach(() => {
  Object.values(service).forEach((fn) => fn.mockReset());
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
  service.getLoyaltySummary.mockResolvedValue(summary());
});

afterEach(cleanup);

describe("LoyaltyView", () => {
  it("shows the balance, what it is worth and how points work, without tiers", async () => {
    service.getLoyaltyTransactions.mockResolvedValue(page([]));
    renderWithClient(<LoyaltyView />);

    expect((await screen.findByTestId("loyalty-balance")).textContent).toBe("1,250 points");
    const balance = within(screen.getByRole("complementary", { name: "Points balance" }));
    expect(balance.getByText("Worth 125 SAR at checkout")).toBeTruthy();
    expect(balance.getByText("Earn 20 points for every 100 SAR spent on products.")).toBeTruthy();
    expect(balance.getByText("10 points = 1 SAR off your next order.")).toBeTruthy();
    expect(balance.getByText("Points never expire.")).toBeTruthy();
    expect(screen.queryByText(/tier|level|gold|silver/i)).toBeNull();
  });

  it("lists earned, used and reversed points with the related order", async () => {
    service.getLoyaltyTransactions.mockResolvedValue(
      page([
        transaction({ id: "tx-3", type: "REVERSAL", pointsDelta: -80, balanceAfter: 0, reversedType: "EARN" }),
        transaction({ id: "tx-2", type: "REDEEM", pointsDelta: -200, balanceAfter: 80, order: { id: "order-2", orderNumber: "ORE-2" } }),
        transaction({ id: "tx-4", type: "REVERSAL", pointsDelta: 200, balanceAfter: 280, reversedType: "REDEEM" }),
        transaction({ id: "tx-1" }),
      ]),
    );
    renderWithClient(<LoyaltyView />);

    await screen.findByText(/Order delivered/);
    const rows = within(screen.getByRole("region", { name: "Points history" })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("p")?.textContent)).toEqual([
      "-80 points — Order reversal",
      "-200 points — Used on order",
      "+200 points — Points returned",
      "+80 points — Order delivered",
    ]);
    expect(within(rows[1]!).getByRole("link", { name: "Order ORE-2" }).getAttribute("href")).toBe("/orders/order-2");
  });

  it("explains how to earn when there is no history yet", async () => {
    service.getLoyaltySummary.mockResolvedValue(summary({ balance: 0, balanceValue: 0 }));
    service.getLoyaltyTransactions.mockResolvedValue(page([]));
    renderWithClient(<LoyaltyView />);

    expect(await screen.findByRole("heading", { name: "No points yet" })).toBeTruthy();
    expect(screen.getByTestId("loyalty-balance").textContent).toBe("0 points");
  });

  it("pages through the history", async () => {
    service.getLoyaltyTransactions.mockImplementation(async ({ page: current }: { page: number }) =>
      ({ ...page([transaction({ id: `tx-${current}`, pointsDelta: current })], 2), pagination: { page: current, limit: 20, total: 21, totalPages: 2 } }),
    );
    renderWithClient(<LoyaltyView />);

    expect(await screen.findByText("Page 1 of 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(service.getLoyaltyTransactions).toHaveBeenLastCalledWith({ page: 2, limit: 20 }));
    expect(await screen.findByText("Page 2 of 2")).toBeTruthy();
  });

  it("offers a retry when the history fails to load", async () => {
    service.getLoyaltyTransactions.mockRejectedValueOnce(new ApiError("down", 500)).mockResolvedValue(page([transaction({})]));
    renderWithClient(<LoyaltyView />);

    expect(await screen.findByRole("heading", { name: "Your points history didn't load" }, { timeout: 4000 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Order delivered/)).toBeTruthy();
  });
});
