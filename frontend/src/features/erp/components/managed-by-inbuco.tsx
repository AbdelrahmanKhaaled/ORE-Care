"use client";

import type { ReactNode } from "react";
import { DatabaseZapIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Explains that the data on the page comes from INBUCO ERP and cannot be edited here. */
export function ManagedByInbucoNotice({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div
      role="note"
      aria-label="Managed by INBUCO"
      className={cn(
        "flex items-start gap-3 rounded-xl border border-sky-200/80 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200",
        className
      )}
    >
      <DatabaseZapIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold">Managed by INBUCO</span>
        <span className="text-sky-900/80 dark:text-sky-200/80">
          {children ??
            "This data is synchronised from the INBUCO ERP and is read-only here. Make changes in INBUCO, then run a synchronisation."}
        </span>
      </div>
    </div>
  );
}
