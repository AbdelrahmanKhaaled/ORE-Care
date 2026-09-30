import { InboxIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  /** Tighter spacing for cards and drawers. */
  compact?: boolean;
  className?: string;
}

export function EmptyState({ icon: Icon = InboxIcon, title, description, action, compact, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-4 text-center",
        compact ? "py-8" : "py-14",
        className,
      )}
    >
      <div
        className={cn(
          "mb-3 flex items-center justify-center rounded-2xl bg-primary/8 text-primary ring-1 ring-primary/15",
          compact ? "size-10" : "size-14",
        )}
      >
        <Icon className={compact ? "size-5" : "size-6"} aria-hidden="true" />
      </div>
      <h3 className={cn("font-semibold tracking-tight text-foreground", compact ? "text-sm" : "text-base")}>{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
