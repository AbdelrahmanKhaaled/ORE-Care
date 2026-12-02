import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { renderWithPermissions } from "@/test/render-with-permissions";
import { ApiError } from "@/types/api-error";
import type { ErpSyncRun, ErpSyncStatusResponse } from "@/types/admin";
import { getErpRuns, getErpStatus, startErpSync } from "@/services/api/erp.api";
import { ErpSyncView } from "./erp-sync-view";
import { summaryGroups } from "../utils/erp-sync";

vi.mock("next/navigation", () => ({ usePathname: () => "/erp-sync", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock("@/services/api/permissions.api", () => ({ getMyPermissions: vi.fn(() => new Promise(() => undefined)) }));
vi.mock("@/services/api/erp.api", () => ({ getErpStatus: vi.fn(), getErpRuns: vi.fn(), startErpSync: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function run(overrides: Partial<ErpSyncRun> = {}): ErpSyncRun {
  return {
    id: "0190a000-0000-7000-8000-0000000000r1",
    type: "FULL",
    status: "SUCCESS",
    startedAt: "2026-11-29T08:00:00.000Z",
    finishedAt: "2026-11-29T08:02:14.000Z",
    triggeredBy: null,
    summary: {
      products: { fetched: 120, created: 4, updated: 10, archived: 2, skuConflicts: 0 },
      stock: { updated: 118 },
      warnings: ["Product 77 references unknown category 9"],
    },
    error: null,
    ...overrides,
  };
}

const failed = run({
  id: "0190a000-0000-7000-8000-0000000000r2",
  type: "INCREMENTAL",
  status: "FAILED",
  startedAt: "2026-11-28T08:00:00.000Z",
  finishedAt: "2026-11-28T08:00:05.000Z",
  summary: null,
  error: "INBUCO responded 503",
});

function status(overrides: Partial<ErpSyncStatusResponse> = {}): ErpSyncStatusResponse {
  return {
    store: { erpExternalId: "S1", name: "ORE Store", currency: "SAR", pricesIncludeVat: true, syncedAt: "2026-11-29T08:00:00.000Z", updatedAt: "2026-11-29T08:00:00.000Z" },
    checkpoint: { value: "2026-11-29T07:59:00Z", updatedAt: "2026-11-29T08:02:14.000Z" },
    isRunning: false,
    lastRun: run(),
    lastSuccessfulRun: run(),
    lastFailedRun: failed,
    counts: { products: 130, activeProducts: 120, categories: 14, activeBranches: 3 },
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(getErpStatus).mockResolvedValue(status());
  vi.mocked(getErpRuns).mockResolvedValue([run(), failed]);
  vi.mocked(startErpSync).mockResolvedValue({ runId: "new-run", status: "RUNNING" });
});

const VIEW = new Set(["ERP_VIEW"]);
const SYNC = new Set(["ERP_VIEW", "ERP_SYNC"]);

describe("<ErpSyncView>", () => {
  it("shows the last success, the last failure with its error, and recent runs with counters and warnings", async () => {
    renderWithPermissions(<ErpSyncView />, { fullAccess: false, codes: VIEW });

    expect(await screen.findByRole("heading", { level: 1, name: "ERP Sync" })).toBeTruthy();
    expect(await screen.findByText("120 / 130")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("INBUCO responded 503");

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]!).getByText("Succeeded")).toBeTruthy();
    expect(within(rows[1]!).getByText("2m 14s")).toBeTruthy();
    expect(rows[1]!.textContent).toContain("Fetched: 120");
    expect(rows[1]!.textContent).not.toContain("Sku conflicts");
    expect(within(rows[1]!).getByText("1 warning")).toBeTruthy();
    expect(within(rows[2]!).getByText("Failed")).toBeTruthy();
    expect(getErpRuns).toHaveBeenCalledWith(20);
  });

  it("hides the sync actions without ERP_SYNC", async () => {
    renderWithPermissions(<ErpSyncView />, { fullAccess: false, codes: VIEW });
    await screen.findByText("120 / 130");
    expect(screen.queryByRole("button", { name: /sync$/i })).toBeNull();
  });

  it("asks for confirmation before a full sync and starts the others directly", async () => {
    renderWithPermissions(<ErpSyncView />, { fullAccess: false, codes: SYNC });
    await screen.findByText("120 / 130");

    fireEvent.click(screen.getByRole("button", { name: "Incremental sync" }));
    await waitFor(() => expect(startErpSync).toHaveBeenCalledWith("INCREMENTAL"));

    vi.mocked(getErpStatus).mockResolvedValue(status());
    await waitFor(() => expect((screen.getByRole("button", { name: "Full sync" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Full sync" }));
    expect(startErpSync).toHaveBeenCalledTimes(1);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start full sync" }));
    await waitFor(() => expect(startErpSync).toHaveBeenCalledWith("FULL"));
  });

  it("shows the running state and disables the actions while a run is in progress", async () => {
    vi.mocked(getErpStatus).mockResolvedValue(
      status({ isRunning: true, lastRun: run({ status: "RUNNING", finishedAt: null, summary: null, type: "STOCK" }) })
    );
    renderWithPermissions(<ErpSyncView />, { fullAccess: true, codes: new Set() });

    expect((await screen.findByRole("status")).textContent).toContain("Stock-only run started");
    for (const name of ["Full sync", "Incremental sync", "Stock-only sync"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("warns when another run is already in progress (409)", async () => {
    vi.mocked(startErpSync).mockRejectedValue(new ApiError("A synchronisation is already running", 409, "CONFLICT"));
    renderWithPermissions(<ErpSyncView />, { fullAccess: false, codes: SYNC });
    await screen.findByText("120 / 130");

    fireEvent.click(screen.getByRole("button", { name: "Stock-only sync" }));
    await waitFor(() => expect(toast.warning).toHaveBeenCalled());
  });

  it("denies admins without ERP_VIEW without calling the API", () => {
    renderWithPermissions(<ErpSyncView />, { fullAccess: false, codes: new Set(["PRODUCTS_VIEW"]) });
    expect(screen.getByText("You don't have access to ERP synchronisation")).toBeTruthy();
    expect(getErpStatus).not.toHaveBeenCalled();
  });
});

describe("summaryGroups", () => {
  it("groups numeric non-zero counters per resource", () => {
    expect(summaryGroups({ branches: { created: 0 }, categories: { orphanParents: 2 } })).toEqual([
      { key: "categories", label: "Categories", counters: [{ key: "orphanParents", label: "Orphan parents", value: 2 }] },
    ]);
    expect(summaryGroups(null)).toEqual([]);
  });
});
