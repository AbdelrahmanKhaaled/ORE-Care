import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

interface FieldProps {
  id: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  className?: string;
  /** Rendered beside the label, e.g. a "Change" link. */
  action?: ReactNode;
  children: ReactNode;
}

/** Label above, control, then hint or error, matching the app's form rhythm. */
export function Field({ id, label, error, hint, className, action, children }: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {action}
      </div>
      {children}
      {error ? (
        <p id={fieldErrorId(id)} role="alert" className="text-[0.8125rem] font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={fieldHintId(id)} className="text-[0.8125rem] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export const fieldErrorId = (id: string) => `${id}-error`;
export const fieldHintId = (id: string) => `${id}-hint`;

/** `aria-describedby` for a control inside `Field`. */
export function describedBy(id: string, { error, hint }: { error?: string; hint?: ReactNode }) {
  if (error) return fieldErrorId(id);
  if (hint) return fieldHintId(id);
  return undefined;
}
