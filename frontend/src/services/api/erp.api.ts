import { get, post } from "./client";
import type { ErpSyncRun, ErpSyncStarted, ErpSyncStatusResponse, ErpSyncType } from "@/types/admin";

export async function getErpStatus(): Promise<ErpSyncStatusResponse> {
  return get<ErpSyncStatusResponse>("/admin/erp/status");
}

/** Newest first; the backend caps `limit` at 100. */
export async function getErpRuns(limit = 20): Promise<ErpSyncRun[]> {
  return get<ErpSyncRun[]>("/admin/erp/runs", { limit });
}

const SYNC_PATH: Record<ErpSyncType, string> = {
  FULL: "/admin/erp/sync/full",
  INCREMENTAL: "/admin/erp/sync/incremental",
  STOCK: "/admin/erp/sync/stock",
};

/** Starts a background run (202). Fails with 409 while another run is in progress. */
export async function startErpSync(type: ErpSyncType): Promise<ErpSyncStarted> {
  return post<ErpSyncStarted>(SYNC_PATH[type]);
}
