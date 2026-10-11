import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import type { LoyaltyCustomerSummary, LoyaltyTransactionItem } from "@/types/admin";
import { getLoyaltyCustomer, getLoyaltyCustomers, getLoyaltyTransactions } from "@/services/api/loyalty.api";
import { LoyaltyCustomerView } from "./loyalty-customer-view";
import { LoyaltyView } from "./loyalty-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/loyalty", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/loyalty.api", () => ({
  getLoyaltyCustomers: vi.fn(),
  getLoyaltyCustomer: vi.fn(),
  getLoyaltyTransactions: vi.fn(),
}));

const CUSTOMER_ID = "0190a000-0000-7000-8000-0000000000c1";
const customer = { id: CUSTOMER_ID, fullName: "Sara Customer", phoneE164: "+966500000001", email: "sara@ore.care" };

function entry(overrides: Partial<LoyaltyTransactionItem> = {}): LoyaltyTransactionItem {
  return {
    id: "0190a000-0000-7000-8000-000000000301",
    type: "EARN",
    pointsDelta: 80,
    balanceAfter: 80,
    monetaryAmount: 400,
    description: "Order ORE-1 delivered",
    order: { id: "0190a000-0000-7000-8000-000000000401", orderNumber: "ORE-1" },
    reversedType: null,
    customer,
    createdAt: "2026-10-01T08:00:00.000Z",
    ...overrides,
  };
}

const ledger = [
  entry({ id: "t3", type: "REVERSAL", pointsDelta: 200, balanceAfter: 80, reversedType: "REDEEM", monetaryAmount: 20, order: { id: "o2", orderNumber: "ORE-2" } }),
  entry({ id: "t2", type: "REDEEM", pointsDelta: -200, balanceAfter: 0, monetaryAmount: 20, order: { id: "o2", orderNumber: "ORE-2" } }),
  entry({ id: "t1" }),
];

function transactionsPage(items: LoyaltyTransactionItem[]) {
  return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 }, currency: "SAR" };
}

const balances: LoyaltyCustomerSummary[] = [{ customer, balance: 1250, balanceValue: 125 }];

const mockedTransactions = vi.mocked(getLoyaltyTransactions);
const mockedCustomers = vi.mocked(getLoyaltyCustomers);
const mockedCustomer = vi.mocked(getLoyaltyCustomer);

beforeEach(() => {
  mockedTransactions.mockResolvedValue(transactionsPage(ledger));
  mockedCustomers.mockResolvedValue({
    items: balances,
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    currency: "SAR",
  });
  mockedCustomer.mockResolvedValue({
    customer,
    balance: 80,
    balanceValue: 8,
    currency: "SAR",
    totals: { earned: 80, redeemed: 200, reversed: 200 },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("<LoyaltyView>", () => {
  it("denies an ADMIN without loyalty.view and never calls the API", () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: false, codes: new Set(["ORDERS_VIEW"]) });

    expect(screen.getByText("You don't have access to loyalty points")).toBeTruthy();
    expect(mockedTransactions).not.toHaveBeenCalled();
    expect(mockedCustomers).not.toHaveBeenCalled();
  });

  it("lists earned, redeemed and reversed entries with customer and order links", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: false, codes: new Set(["LOYALTY_VIEW", "ORDERS_VIEW"]) });

    await screen.findAllByText("Sara Customer");
    expect(mockedTransactions).toHaveBeenCalledWith({ page: 1, limit: 20 });

    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[2]?.textContent)).toEqual([
      "ReversedPoints returned (order cancelled)",
      "RedeemedUsed on order",
      "EarnedOrder delivered",
    ]);
    expect(rows.map((row) => within(row).getAllByRole("cell")[3]?.textContent)).toEqual([
      "+200 points",
      "-200 points",
      "+80 points",
    ]);
    expect(within(rows[2]!).getByText("400 SAR")).toBeTruthy();
    expect(within(rows[1]!).getByRole("link", { name: "ORE-2" }).getAttribute("href")).toBe("/orders/o2");
    expect(within(rows[2]!).getByRole("link", { name: "Sara Customer" }).getAttribute("href")).toBe(`/loyalty/${CUSTOMER_ID}`);
  });

  it("shows order numbers as plain text without orders.view", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: false, codes: new Set(["LOYALTY_VIEW"]) });

    await screen.findAllByText("Sara Customer");
    expect(screen.queryByRole("link", { name: "ORE-1" })).toBeNull();
    expect(screen.getByText("ORE-1")).toBeTruthy();
  });

  it("filters by type, date range and search", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: true, codes: new Set() });
    await screen.findAllByText("Sara Customer");

    fireEvent.change(screen.getByLabelText("Filter by type"), { target: { value: "REDEEM" } });
    await waitFor(() => expect(mockedTransactions).toHaveBeenLastCalledWith({ page: 1, limit: 20, type: "REDEEM" }));

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-30" } });
    await waitFor(() =>
      expect(mockedTransactions).toHaveBeenLastCalledWith({
        page: 1,
        limit: 20,
        type: "REDEEM",
        from: "2026-09-01T00:00:00.000Z",
        to: "2026-09-30T23:59:59.999Z",
      })
    );

    fireEvent.change(screen.getByLabelText("Search points transactions"), { target: { value: "ORE-2" } });
    await waitFor(() => expect(mockedTransactions.mock.calls.at(-1)?.[0]).toMatchObject({ search: "ORE-2" }));
  });

  it("does not query with an inverted date range", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: true, codes: new Set() });
    await screen.findAllByText("Sara Customer");

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-01" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-20" } });

    expect(await screen.findByText(/start date must be on or before/)).toBeTruthy();
    expect(mockedTransactions.mock.calls.some(([query]) => query?.from === "2026-09-20T00:00:00.000Z")).toBe(false);
  });

  it("shows customer balances with their value and a history link", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: true, codes: new Set() });
    fireEvent.click(screen.getByRole("button", { name: "Customer balances" }));

    const table = within(await screen.findByRole("region", { name: "Customer points balances" }));
    expect(await table.findByText("1,250 points")).toBeTruthy();
    expect(table.getByText("125 SAR")).toBeTruthy();
    expect(table.getByRole("link", { name: "View points history for Sara Customer" }).getAttribute("href")).toBe(
      `/loyalty/${CUSTOMER_ID}`
    );

    fireEvent.change(screen.getByLabelText("Search customers"), { target: { value: "sara" } });
    await waitFor(() => expect(mockedCustomers).toHaveBeenLastCalledWith({ page: 1, limit: 20, search: "sara" }));
  });

  it("offers no way to adjust points", async () => {
    renderWithPermissions(<LoyaltyView />, { fullAccess: true, codes: new Set() });
    await screen.findAllByText("Sara Customer");
    expect(screen.queryByRole("button", { name: /adjust|add points|edit/i })).toBeNull();
  });
});

describe("<LoyaltyCustomerView>", () => {
  it("shows the balance, totals and the customer's own history", async () => {
    renderWithPermissions(<LoyaltyCustomerView userId={CUSTOMER_ID} />, { fullAccess: true, codes: new Set() });

    expect(await screen.findByRole("heading", { name: "Sara Customer" })).toBeTruthy();
    const balance = await screen.findByTestId("loyalty-customer-balance");
    expect(balance.textContent).toContain("80 points");
    expect(balance.textContent).toContain("Worth 8 SAR");

    await waitFor(() => expect(mockedTransactions).toHaveBeenCalledWith({ page: 1, limit: 20, userId: CUSTOMER_ID }));
    expect(screen.queryByLabelText("Search points transactions")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Customer" })).toBeNull();
  });

  it("rejects an invalid customer id without calling the API", () => {
    renderWithPermissions(<LoyaltyCustomerView userId="not-a-uuid" />, { fullAccess: true, codes: new Set() });

    expect(screen.getByText("This link doesn't point to a customer")).toBeTruthy();
    expect(mockedCustomer).not.toHaveBeenCalled();
  });
});
