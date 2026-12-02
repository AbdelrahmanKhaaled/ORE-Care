import type { ErpSyncRun, ErpSyncRunType, ErpSyncStatus, ErpSyncSummary, ErpSyncType } from "@/types/admin";

export const SYNC_TYPE_LABEL: Record<ErpSyncRunType, string> = {
  FULL: "Full",
  INCREMENTAL: "Incremental",
  STOCK: "Stock-only",
  RECONCILIATION: "Daily reconciliation",
};

export const SYNC_TYPE_DESCRIPTION: Record<ErpSyncType, string> = {
  FULL: "Re-imports the store, branches, categories, every product and all stock. Can take several minutes.",
  INCREMENTAL: "Imports products changed since the last checkpoint, then their stock.",
  STOCK: "Refreshes branch stock for every product; catalog data is left unchanged.",
};

export const SYNC_STATUS_LABEL: Record<ErpSyncStatus, string> = {
  RUNNING: "Running",
  SUCCESS: "Succeeded",
  FAILED: "Failed",
};

const RESOURCE_LABEL: Record<"branches" | "categories" | "products" | "stock", string> = {
  branches: "Branches",
  categories: "Categories",
  products: "Products",
  stock: "Stock",
};

/** camelCase counter key → "Sku conflicts"-style label. */
export function counterLabel(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface SummaryGroup {
  key: keyof typeof RESOURCE_LABEL;
  label: string;
  counters: Array<{ key: string; label: string; value: number }>;
}

/** Numeric counters of a run summary, grouped per resource; zero counters are dropped. */
export function summaryGroups(summary: ErpSyncSummary | null | undefined): SummaryGroup[] {
  if (!summary) return [];
  return (Object.keys(RESOURCE_LABEL) as Array<keyof typeof RESOURCE_LABEL>).flatMap((key) => {
    const counters = Object.entries(summary[key] ?? {})
      .filter((entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] !== 0)
      .map(([name, value]) => ({ key: name, label: counterLabel(name), value }));
    return counters.length > 0 ? [{ key, label: RESOURCE_LABEL[key], counters }] : [];
  });
}

export function summaryWarnings(summary: ErpSyncSummary | null | undefined): string[] {
  return Array.isArray(summary?.warnings) ? summary.warnings.filter((w): w is string => typeof w === "string") : [];
}

/** "2m 14s" between start and finish; null while running. */
export function runDuration(run: Pick<ErpSyncRun, "startedAt" | "finishedAt">): string | null {
  if (!run.finishedAt) return null;
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}
