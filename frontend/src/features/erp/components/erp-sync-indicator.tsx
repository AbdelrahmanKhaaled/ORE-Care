"use client";

import Link from "next/link";
import { AlertTriangleIcon, CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useErpStatusIndicator } from "../hooks/use-erp-sync";

/**
 * Compact ERP sync state for catalog pages. Renders nothing for admins without
 * ERP_VIEW, so it never triggers a forbidden request.
 */
export function ErpSyncIndicator({ className }: { className?: string }) {
  const { canView, data, isPending, isError } = useErpStatusIndicator();
  if (!canView || isPending || isError || !data) return null;

  const lastSuccess = data.lastSuccessfulRun;
  const lastFailure = data.lastFailedRun;
  const failedMostRecently =
    lastFailure && (!lastSuccess || new Date(lastFailure.startedAt) > new Date(lastSuccess.startedAt));

  const tone = data.isRunning
    ? "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300"
    : failedMostRecently
      ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
      : "border-border bg-card text-muted-foreground";

  return (
    <Link
      href="/erp-sync"
      aria-label="ERP sync status"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        tone,
        className
      )}
    >
      {data.isRunning ? (
        <>
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
          ERP sync running…
        </>
      ) : failedMostRecently ? (
        <>
          <AlertTriangleIcon className="size-3.5" aria-hidden="true" />
          Last ERP sync failed
        </>
      ) : (
        <>
          <CheckCircle2Icon className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          {lastSuccess ? `ERP synced ${formatDateTime(lastSuccess.finishedAt ?? lastSuccess.startedAt)}` : "Never synced with ERP"}
        </>
      )}
    </Link>
  );
}
