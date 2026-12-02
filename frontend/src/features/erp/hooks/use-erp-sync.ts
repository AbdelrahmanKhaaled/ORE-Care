"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getErpRuns, getErpStatus, startErpSync } from "@/services/api/erp.api";
import { useCan } from "@/components/shared/can";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { isApiError } from "@/types/api-error";
import type { ErpSyncRun, ErpSyncStatusResponse, ErpSyncType } from "@/types/admin";
import { SYNC_TYPE_LABEL } from "../utils/erp-sync";

/** How often the status and run list are re-read while a synchronisation is running. */
export const ERP_POLL_MS = 3_000;
export const ERP_RUNS_LIMIT = 20;

export function useErpStatus(options: { enabled?: boolean } = {}) {
  return useQuery<ErpSyncStatusResponse>({
    queryKey: adminKeys.erp.status(),
    queryFn: getErpStatus,
    enabled: options.enabled ?? true,
    refetchInterval: (query) => (query.state.data?.isRunning ? ERP_POLL_MS : false),
    staleTime: 10_000,
  });
}

export function useErpRuns(isRunning: boolean, limit = ERP_RUNS_LIMIT) {
  return useQuery<ErpSyncRun[]>({
    queryKey: adminKeys.erp.runs(limit),
    queryFn: () => getErpRuns(limit),
    refetchInterval: isRunning ? ERP_POLL_MS : false,
  });
}

/** Data the synchronisation writes; refreshed when a run finishes. */
const SYNCED_RESOURCES = [
  adminKeys.products.all,
  adminKeys.inventory.all,
  adminKeys.categories.all,
  adminKeys.brands.all,
  adminKeys.branches.all,
  adminKeys.dashboard(),
];

/** Refetches the catalog once a running synchronisation finishes. */
export function useRefreshCatalogWhenSyncEnds(isRunning: boolean | undefined) {
  const queryClient = useQueryClient();
  const previous = React.useRef<boolean | undefined>(undefined);

  React.useEffect(() => {
    const wasRunning = previous.current;
    previous.current = isRunning;
    if (wasRunning && isRunning === false) {
      for (const queryKey of SYNCED_RESOURCES) void queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: adminKeys.erp.all });
    }
  }, [isRunning, queryClient]);
}

export function useStartErpSync() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (type: ErpSyncType) => startErpSync(type),
    onSuccess: (_data, type) => {
      notifySuccess(`${SYNC_TYPE_LABEL[type]} synchronisation started`);
      // Show the running state immediately; polling takes over from here.
      queryClient.setQueryData<ErpSyncStatusResponse>(adminKeys.erp.status(), (current) =>
        current ? { ...current, isRunning: true } : current
      );
      void queryClient.invalidateQueries({ queryKey: adminKeys.erp.all });
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 409) {
        notifyWarning("A synchronisation is already running. Wait for it to finish.");
        void queryClient.invalidateQueries({ queryKey: adminKeys.erp.all });
        return;
      }
      notifyError(error, "The synchronisation could not be started");
    },
  });
}

/** Status for small indicators on other pages; silent for admins without ERP_VIEW. */
export function useErpStatusIndicator() {
  const canView = useCan("erp.view");
  const status = useErpStatus({ enabled: canView });
  useRefreshCatalogWhenSyncEnds(status.data?.isRunning);
  return { canView, ...status };
}
