import { HistoryIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { OrderStatusBadge, orderStatusLabel } from "@/design-system/components/badges";
import { formatDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderDetail } from "@/types/admin";

/** Newest first, so the latest change is at the top. */
export function OrderTimeline({ history }: { history: OrderDetail["statusHistory"] }) {
  const entries = [...history].reverse();

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading icon={HistoryIcon} tone="violet" title="Timeline" description="Every status change on this order" />
      {entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">No status changes recorded yet.</p>
      ) : (
        <ol className="relative flex flex-col gap-5 ps-5">
          <span aria-hidden="true" className="absolute inset-y-1 start-[5px] w-px bg-border" />
          {entries.map((entry, index) => (
            <li
              key={`${entry.toStatus}-${entry.createdAt}`}
              className="relative flex flex-col gap-1 animate-in fade-in slide-in-from-bottom-1"
              style={{ animationDelay: `${index * 40}ms`, animationFillMode: "backwards" }}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute -start-5 top-1 size-[11px] rounded-full border-2 border-card",
                  index === 0 ? "bg-primary ring-4 ring-primary/15" : "bg-muted-foreground/40"
                )}
              />
              <div className="flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={entry.toStatus} dot={false} />
                <time dateTime={entry.createdAt} className="text-[11px] text-muted-foreground">
                  {formatDate(entry.createdAt)} · {formatTime(entry.createdAt)}
                </time>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {entry.fromStatus
                  ? `${orderStatusLabel(entry.fromStatus)} → ${orderStatusLabel(entry.toStatus)}`
                  : "Order placed by the customer"}
              </p>
              {entry.note ? (
                <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs leading-relaxed text-foreground/85">{entry.note}</p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </SurfaceCard>
  );
}
