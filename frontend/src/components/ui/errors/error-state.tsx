import { AlertTriangleIcon, RotateCwIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { BrandButton } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  title?: string;
  message?: string;
  icon?: LucideIcon;
  tone?: "danger" | "warning" | "neutral";
  onRetry?: () => void;
  isRetrying?: boolean;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

const TONES = {
  danger: "bg-rose-50 text-rose-600 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:ring-rose-900/60",
  warning: "bg-amber-50 text-amber-600 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:ring-amber-900/60",
  neutral: "bg-muted text-muted-foreground ring-border",
};

export function ErrorState({
  title = "Something went wrong",
  message,
  icon: Icon = AlertTriangleIcon,
  tone = "danger",
  onRetry,
  isRetrying,
  action,
  compact,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-6 text-center",
        compact ? "py-8" : "py-14",
        className,
      )}
    >
      <div className={cn("mb-3 flex items-center justify-center rounded-2xl ring-1", compact ? "size-10" : "size-14", TONES[tone])}>
        <Icon className={compact ? "size-5" : "size-6"} aria-hidden="true" />
      </div>
      <h3 className={cn("font-semibold tracking-tight text-foreground", compact ? "text-sm" : "text-base")}>{title}</h3>
      {message ? <p className="mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">{message}</p> : null}
      {onRetry || action ? (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {onRetry ? (
            <BrandButton
              variant="outline"
              size="sm"
              onClick={onRetry}
              isLoading={isRetrying}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Try again
            </BrandButton>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}
