"use client";

import * as React from "react";
import { ArrowDownIcon, ArrowUpIcon, AlertTriangleIcon, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

export interface MetricCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label: string;
  value?: string | number;
  icon: LucideIcon;
  /** Only pass a trend that comes from real API data. */
  trend?: {
    value: string;
    isPositive: boolean;
    periodLabel?: string;
  };
  hint?: string;
  accent?: "brand" | "violet" | "slate" | "amber";
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

const BRAND_ACCENT = {
  iconBg: "bg-primary/10 text-primary ring-primary/15 dark:bg-primary/15",
  borderGlow: "hover:border-primary/35",
  topBar: "from-primary/80 via-primary to-primary/60",
};

const ACCENT_STYLES = {
  brand: BRAND_ACCENT,
  violet: {
    iconBg: "bg-[#8B5CF6]/15 text-[#6D28D9] ring-[#8B5CF6]/25 dark:bg-[#8B5CF6]/20 dark:text-[#C4B5FD]",
    borderGlow: "hover:border-[#8B5CF6]/50",
    topBar: "from-[#C4B5FD] via-[#8B5CF6] to-[#7C3AED]",
  },
  slate: {
    iconBg: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700",
    borderGlow: "hover:border-slate-300 dark:hover:border-slate-600",
    topBar: "from-slate-300 via-slate-400 to-slate-300 dark:from-slate-600 dark:via-slate-500 dark:to-slate-600",
  },
  amber: {
    iconBg: "bg-amber-50 text-amber-700 ring-amber-200/70 dark:bg-amber-950/40 dark:text-amber-400 dark:ring-amber-900/60",
    borderGlow: "hover:border-amber-300/70",
    topBar: "from-amber-300 via-amber-400 to-amber-300",
  },
} as const;

export function MetricCard({
  label,
  value,
  icon: Icon,
  trend,
  hint,
  accent = "brand",
  isLoading,
  error,
  onRetry,
  className,
  ...props
}: MetricCardProps) {
  const accentStyles = ACCENT_STYLES[accent] ?? BRAND_ACCENT;

  return (
    <div
      className={cn(
        "group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-border bg-card p-5 shadow-xs transition-all duration-300 hover:-translate-y-px hover:shadow-md",
        accentStyles.borderGlow,
        className
      )}
      {...props}
    >
      <div className={cn("absolute inset-x-0 top-0 h-0.75 bg-gradient-to-r", accentStyles.topBar)} aria-hidden="true" />

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {label}
          </span>
          {isLoading ? (
            <Skeleton className="my-1 h-8 w-28 rounded-md" />
          ) : error ? (
            <div className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
              <AlertTriangleIcon className="size-3.5" aria-hidden="true" />
              <span>Failed to load</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="font-medium underline underline-offset-2 hover:text-destructive/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <span className="truncate text-2xl font-bold tracking-tight text-foreground tabular-nums xl:text-[1.75rem]">
              {value ?? "—"}
            </span>
          )}
        </div>
        <div
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 transition-transform duration-200 group-hover:scale-105",
            accentStyles.iconBg
          )}
          aria-hidden="true"
        >
          <Icon className="size-5" />
        </div>
      </div>

      <div className="mt-4 flex min-h-5 items-center justify-between border-t border-border/60 pt-3 text-xs text-muted-foreground">
        {trend ? (
          <div className="flex min-w-0 items-center gap-1.5 font-medium">
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
                trend.isPositive
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                  : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-400"
              )}
            >
              {trend.isPositive ? (
                <ArrowUpIcon className="size-3" aria-hidden="true" />
              ) : (
                <ArrowDownIcon className="size-3" aria-hidden="true" />
              )}
              {trend.value}
            </span>
            {trend.periodLabel ? <span className="truncate text-muted-foreground">{trend.periodLabel}</span> : null}
          </div>
        ) : (
          <span className="truncate">{hint ?? "\u00a0"}</span>
        )}
      </div>
    </div>
  );
}

export function SurfaceCard({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-xl border border-border bg-card p-5 shadow-xs transition-all duration-200 sm:p-6",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Consistent title row for dashboard cards: icon tile, title, subtitle, optional trailing action. */
export function CardHeading({
  icon: Icon,
  title,
  description,
  action,
  tone = "brand",
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: "brand" | "violet" | "amber";
  className?: string;
}) {
  const toneClass = {
    brand: "bg-primary/10 text-primary",
    violet: "bg-[#8B5CF6]/15 text-[#6D28D9] dark:text-[#C4B5FD]",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400",
  }[tone];

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3", className)}>
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon ? (
          <div className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", toneClass)} aria-hidden="true">
            <Icon className="size-4" />
          </div>
        ) : null}
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-foreground">{title}</h2>
          {description ? <p className="truncate text-[11px] text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {action}
    </div>
  );
}
