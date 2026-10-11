import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  tone?: "brand" | "danger";
}

/**
 * The app's empty screens pair a soft 3D lavender illustration with a bold title, a gray line and
 * a gradient CTA. The web version uses a layered lavender orb so no raster art is needed.
 */
export function EmptyState({ icon: Icon, title, description, action, className, tone = "brand" }: EmptyStateProps) {
  return (
    <div className={cn("mx-auto flex max-w-md flex-col items-center gap-5 py-12 text-center", className)}>
      <div className="relative flex size-36 items-center justify-center">
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-0 rounded-full blur-2xl",
            tone === "danger" ? "bg-danger-soft" : "bg-brand-200/70",
          )}
        />
        <span
          aria-hidden="true"
          className="absolute inset-4 rounded-full bg-[radial-gradient(circle_at_30%_25%,#ffffff_0%,var(--color-lavender-strong)_55%,var(--color-brand-200)_100%)] shadow-float"
        />
        <Icon
          aria-hidden="true"
          strokeWidth={1.6}
          className={cn("relative size-14", tone === "danger" ? "text-danger" : "text-brand-600")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>
        {description ? <p className="text-[0.9375rem] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center justify-center gap-3">{action}</div> : null}
    </div>
  );
}
