import { ChevronRight, CircleAlert, CircleCheck, Clock } from "lucide-react";
import Link from "next/link";

import { skinAnalysisHref } from "@/features/skin-analysis/lib/skin-analysis";
import { formatOrderDateTime } from "@/features/orders/lib/orders";
import { cn } from "@/lib/utils";
import type { SkinAnalysisStatus, SkinAnalysisSummary } from "@/types/skin-analysis";

const STATUS: Record<SkinAnalysisStatus, { label: string; icon: typeof CircleCheck; className: string }> = {
  COMPLETED: { label: "Completed", icon: CircleCheck, className: "text-success" },
  FAILED: { label: "Couldn't complete", icon: CircleAlert, className: "text-danger" },
  PROCESSING: { label: "In progress", icon: Clock, className: "text-muted" },
  PENDING: { label: "In progress", icon: Clock, className: "text-muted" },
};

/** `GET /skin-analysis`: every recent analysis, with the one on screen marked as current. */
export function AnalysisHistory({ items, currentId }: { items: SkinAnalysisSummary[]; currentId: string | null }) {
  return (
    <section aria-labelledby="skin-history-title" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5 shadow-soft sm:p-6">
      <h3 id="skin-history-title" className="text-lg font-bold tracking-tight text-ink">
        Your analyses
      </h3>
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item, index) => {
          const status = STATUS[item.status];
          const StatusIcon = status.icon;
          const current = item.id === currentId;
          return (
            <li key={item.id}>
              <Link
                href={skinAnalysisHref(item.id)}
                scroll={false}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "-mx-2 flex min-h-14 items-center gap-3 rounded-card px-2 py-3 transition-colors hover:bg-lavender/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                  current && "bg-lavender",
                )}
              >
                <StatusIcon aria-hidden="true" className={cn("size-5 shrink-0", status.className)} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-semibold text-ink">
                    {formatOrderDateTime(item.createdAt)}
                    {index === 0 ? <span className="ml-2 text-xs font-bold text-brand-600">Latest</span> : null}
                  </span>
                  <span className="text-xs text-muted">
                    {status.label}
                    {current ? " · Viewing" : ""}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
