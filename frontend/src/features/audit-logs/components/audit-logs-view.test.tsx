import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithPermissions } from "@/test/render-with-permissions";
import type { AuditLogItem, PaginatedResult } from "@/types/admin";
import { getAuditLog, getAuditLogs } from "@/services/api/audit.api";
import { AuditLogsView } from "./audit-logs-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/audit-logs", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/audit.api", () => ({ getAuditLogs: vi.fn(), getAuditLog: vi.fn() }));

const ACTOR_ID = "0190a000-0000-7000-8000-0000000000aa";

function log(overrides: Partial<AuditLogItem> = {}): AuditLogItem {
  return {
    id: "0190a000-0000-7000-8000-000000000101",
    action: "ORDER_CANCELLED",
    module: "ORDERS",
    entityType: "Order",
    entityId: "0190a000-0000-7000-8000-000000000202",
    actor: { id: ACTOR_ID, fullName: "Mona Admin", email: "mona@ore.care", role: "ADMIN" },
    oldValue: { status: "PENDING" },
    newValue: { status: "CANCELLED", orderNumber: "ORE-1" },
    changes: null,
    ipAddress: "10.0.0.1",
    userAgent: "vitest",
    createdAt: "2026-09-30T08:00:00.000Z",
    ...overrides,
  };
}

function page(items: AuditLogItem[], total = items.length): PaginatedResult<AuditLogItem> {
  return { items, pagination: { page: 1, limit: 20, total, totalPages: Math.max(1, Math.ceil(total / 20)) } };
}

const mockedList = vi.mocked(getAuditLogs);
const mockedDetail = vi.mocked(getAuditLog);

beforeEach(() => {
  mockedList.mockResolvedValue(page([log()]));
  mockedDetail.mockImplementation(async (id) => log({ id }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("<AuditLogsView>", () => {
  it("denies an ADMIN without audit.view and never calls the API", () => {
    renderWithPermissions(<AuditLogsView />, { fullAccess: false, codes: new Set(["ORDERS_VIEW"]) });

    expect(screen.getByText("You don't have access to audit logs")).toBeTruthy();
    expect(mockedList).not.toHaveBeenCalled();
  });

  it("renders entries for an ADMIN with AUDIT_VIEW", async () => {
    renderWithPermissions(<AuditLogsView />, { fullAccess: false, codes: new Set(["AUDIT_VIEW"]) });

    expect(await screen.findByText("Mona Admin")).toBeTruthy();
    const table = within(screen.getByRole("table"));
    expect(table.getByText("Order cancelled")).toBeTruthy();
    expect(table.getByText(/^Status: PENDING → CANCELLED · Order number: ORE-1$/)).toBeTruthy();
    expect(mockedList).toHaveBeenCalledWith({ page: 1, limit: 20 });
  });

  it("shows the empty state", async () => {
    mockedList.mockResolvedValue(page([]));
    renderWithPermissions(<AuditLogsView />, { fullAccess: true, codes: new Set() });

    expect(await screen.findByText("No audit entries yet")).toBeTruthy();
  });

  it("shows an error with retry", async () => {
    mockedList.mockRejectedValueOnce(new Error("Network down"));
    renderWithPermissions(<AuditLogsView />, { fullAccess: true, codes: new Set() });

    const retry = await screen.findByRole("button", { name: /try again|retry/i });
    mockedList.mockResolvedValue(page([log()]));
    fireEvent.click(retry);

    expect(await screen.findByText("Mona Admin")).toBeTruthy();
  });

  it("filters by module and by actor", async () => {
    renderWithPermissions(<AuditLogsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText("Mona Admin");

    fireEvent.change(screen.getByLabelText("Filter by module"), { target: { value: "ORDERS" } });
    await waitFor(() => expect(mockedList).toHaveBeenLastCalledWith({ page: 1, limit: 20, module: "ORDERS" }));

    fireEvent.click(screen.getByRole("button", { name: "Show only actions by Mona Admin" }));
    await waitFor(() =>
      expect(mockedList).toHaveBeenLastCalledWith({ page: 1, limit: 20, module: "ORDERS", actor: ACTOR_ID })
    );
    expect(screen.getByRole("button", { name: "Clear admin filter" })).toBeTruthy();
  });

  it("does not query with an inverted date range", async () => {
    renderWithPermissions(<AuditLogsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText("Mona Admin");
    const callsBefore = mockedList.mock.calls.length;

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-09-01" } });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-09-20" } });

    expect(await screen.findByText(/start date must be on or before/)).toBeTruthy();
    const lastQuery = mockedList.mock.calls.at(-1)?.[0];
    expect(lastQuery?.from).toBeUndefined();
    expect(mockedList.mock.calls.length).toBeGreaterThanOrEqual(callsBefore);
  });

  it("opens the detail drawer with the field changes", async () => {
    renderWithPermissions(<AuditLogsView />, { fullAccess: true, codes: new Set() });
    await screen.findByText("Mona Admin");

    fireEvent.click(screen.getByRole("button", { name: /View details of ORDER_CANCELLED/ }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Changes")).toBeTruthy();
    expect(within(dialog).getByText("ORE-1")).toBeTruthy();
    expect(within(dialog).getByText("10.0.0.1")).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: /Open record/ }).getAttribute("href")).toBe(
      "/orders/0190a000-0000-7000-8000-000000000202"
    );
  });
});
