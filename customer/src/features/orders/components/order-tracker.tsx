import { Check, X } from "lucide-react";

import { ORDER_STATUS, type Tracker, formatOrderDateTime, timeline, visibleNote } from "@/features/orders/lib/orders";
import { cn } from "@/lib/utils";
import { LabelledUserText } from "@/features/orders/components/user-text";
import type { OrderStatusHistoryEntry } from "@/types/order";

const STATE_TEXT = { complete: "completed", current: "current step", upcoming: "not reached yet" } as const;

/** Vertical on phones, a horizontal stepper from `sm` up. Only real statuses are drawn. */
export function OrderTracker({ tracker }: { tracker: Tracker }) {
  return (
    <ol aria-label="Order progress" className="flex flex-col gap-0 sm:flex-row sm:gap-2">
      {tracker.steps.map((step, index) => {
        const last = index === tracker.steps.length - 1 && !tracker.cancelled;
        return (
          <li
            key={step.status}
            aria-current={step.state === "current" ? "step" : undefined}
            className="relative flex gap-3 pb-6 last:pb-0 sm:flex-1 sm:flex-col sm:items-center sm:gap-2 sm:pb-0 sm:text-center"
          >
            {last ? null : (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-8 bottom-0 left-[0.9375rem] w-0.5 sm:top-[0.9375rem] sm:right-[calc(-50%+1.25rem)] sm:bottom-auto sm:left-[calc(50%+1.25rem)] sm:h-0.5 sm:w-auto",
                  step.state === "complete" ? "bg-brand-500" : "bg-line-strong",
                )}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full",
                step.state === "complete" && "bg-brand-600 text-white",
                step.state === "current" && "bg-brand-gradient text-white shadow-glow ring-4 ring-brand-100",
                step.state === "upcoming" && "border-2 border-line-strong bg-surface",
              )}
            >
              {step.state === "complete" ? <Check className="size-4" /> : step.state === "current" ? <span className="size-2.5 rounded-full bg-white" /> : null}
            </span>
            <span className="flex min-w-0 flex-col pt-1 sm:pt-0">
              <span className={cn("text-sm", step.state === "upcoming" ? "font-medium text-muted" : "font-bold text-ink")}>
                {step.label}
                <span className="sr-only">, {STATE_TEXT[step.state]}</span>
              </span>
              {step.reachedAt ? <span className="text-xs text-muted">{formatOrderDateTime(step.reachedAt)}</span> : null}
            </span>
          </li>
        );
      })}
      {tracker.cancelled ? (
        <li aria-current="step" className="relative flex gap-3 sm:flex-1 sm:flex-col sm:items-center sm:gap-2 sm:text-center">
          <span aria-hidden="true" className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full bg-danger text-white">
            <X className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col pt-1 sm:pt-0">
            <span className="text-sm font-bold text-danger">
              Cancelled<span className="sr-only">, current status</span>
            </span>
            {tracker.cancelled.at ? <span className="text-xs text-muted">{formatOrderDateTime(tracker.cancelled.at)}</span> : null}
          </span>
        </li>
      ) : null}
    </ol>
  );
}

/** The customer-facing note of one status; renders nothing when empty. Text is escaped by React and wraps (long words, RTL). */
export function StatusNote({ note }: { note: string | null | undefined }) {
  const text = visibleNote(note);
  if (!text) return null;
  return <LabelledUserText label="Note from ORE Care:" text={text} testId="status-note" className="text-ink-soft" labelClassName="font-semibold text-ink" />;
}

/** Status history, newest first: each entry shows its label, its transition time and its OWN note. */
export function OrderHistory({ history }: { history: OrderStatusHistoryEntry[] }) {
  const entries = timeline(history);
  return (
    <ol aria-label="Status history" className="flex flex-col">
      {entries.map((entry, index) => (
        <li key={`${entry.toStatus}-${entry.createdAt}-${index}`} className="relative flex gap-3 pb-5 last:pb-0">
          {index < entries.length - 1 ? (
            <span aria-hidden="true" className="absolute top-4 bottom-0 left-[0.3125rem] w-px bg-line-strong" />
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              "relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full",
              entry.toStatus === "CANCELLED" ? "bg-danger" : index === 0 ? "bg-brand-600" : "bg-brand-300",
            )}
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-semibold text-ink">{ORDER_STATUS[entry.toStatus].label}</p>
            <p className="text-xs text-muted">
              <time dateTime={entry.createdAt}>{formatOrderDateTime(entry.createdAt)}</time>
            </p>
            <StatusNote note={entry.note} />
          </div>
        </li>
      ))}
    </ol>
  );
}
