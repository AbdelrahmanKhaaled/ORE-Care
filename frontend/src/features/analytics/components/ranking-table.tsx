"use client";

import * as React from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { BrandButton } from "@/design-system/components/buttons";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/errors";
import { formatMoney } from "@/lib/format";
import type { RankingRow } from "../types/analytics.types";
import { barWidth, formatCount } from "../utils/analytics-format";
import { InfoTip } from "./info-tip";

const COLLAPSED_ROWS = 5;

/**
 * Rows arrive already ranked by the backend (units sold, then revenue).
 * Remount with a new `key` when filters change to collapse the list again.
 */
export function RankingTable({
  icon,
  tone,
  title,
  description,
  info,
  itemLabel,
  rows = [],
  isLoading,
  emptyTitle,
  emptyDescription,
}: {
  icon: LucideIcon;
  tone?: "brand" | "violet" | "amber";
  title: string;
  description: string;
  info: string;
  itemLabel: string;
  rows?: RankingRow[];
  isLoading: boolean;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const maxUnits = rows[0] ? Math.max(...rows.map((r) => r.quantitySold)) : 0;

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={icon}
        tone={tone}
        title={title}
        description={description}
        action={<InfoTip label={`About ${title.toLowerCase()}`}>{info}</InfoTip>}
      />

      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label={`Loading ${title.toLowerCase()}`}>
          {Array.from({ length: COLLAPSED_ROWS }, (_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="size-6 rounded-md" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState compact icon={icon} title={emptyTitle} description={emptyDescription} />
      ) : (
        <>
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[420px] text-left text-xs">
              <caption className="sr-only">{title}</caption>
              <thead className="text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th scope="col" className="w-10 px-5 pb-2 font-semibold sm:px-6">#</th>
                  <th scope="col" className="pb-2 font-semibold">{itemLabel}</th>
                  <th scope="col" className="pb-2 text-right font-semibold">Units sold</th>
                  <th scope="col" className="px-5 pb-2 text-right font-semibold sm:px-6">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {visible.map((row, index) => (
                  <tr
                    key={row.id}
                    className="transition-colors animate-in fade-in hover:bg-primary/[0.03]"
                    style={{ animationDelay: `${Math.min(index, 10) * 30}ms`, animationFillMode: "backwards" }}
                  >
                    <td className="px-5 py-2.5 sm:px-6">
                      <span
                        className={
                          index < 3
                            ? "inline-flex size-6 items-center justify-center rounded-md bg-primary/10 font-mono text-[11px] font-bold text-primary"
                            : "inline-flex size-6 items-center justify-center font-mono text-[11px] text-muted-foreground"
                        }
                      >
                        {index + 1}
                      </span>
                    </td>
                    <td className="py-2.5 pe-3">
                      <div className="flex min-w-0 flex-col gap-1.5">
                        {row.href ? (
                          <Link
                            href={row.href}
                            className="truncate font-medium text-foreground underline-offset-2 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {row.name}
                          </Link>
                        ) : (
                          <span className="truncate font-medium text-foreground">{row.name}</span>
                        )}
                        <div className="h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-primary to-[#8B5CF6] transition-[width] duration-700"
                            style={{ width: barWidth(row.quantitySold, maxUnits) }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-muted-foreground">{formatCount(row.quantitySold)}</td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums text-primary sm:px-6">{formatMoney(row.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {rows.length > COLLAPSED_ROWS ? (
            <BrandButton variant="ghost" size="sm" className="self-center" onClick={() => setExpanded((prev) => !prev)} aria-expanded={expanded}>
              {expanded ? "Show top 5" : `Show all ${rows.length}`}
            </BrandButton>
          ) : null}
        </>
      )}
    </SurfaceCard>
  );
}
