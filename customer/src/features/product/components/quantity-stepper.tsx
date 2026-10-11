"use client";

import { Minus, Plus } from "lucide-react";
import { useId, useState } from "react";

import { clampQuantity } from "@/features/product/lib/product-detail";
import { cn } from "@/lib/utils";

interface QuantityStepperProps {
  value: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  className?: string;
  /** `sm` is the compact lavender pill used on cart lines. */
  size?: "md" | "sm";
  /** Names the item when several steppers share a page, e.g. "CeraVe Cleanser, 236 ml". */
  itemLabel?: string;
  /** Marks a change as in flight without disabling the controls, so keyboard focus stays put. */
  busy?: boolean;
}

/**
 * − / + pill with an editable number. Typed values are committed on blur or Enter and clamped
 * to 1…max; anything above the stock limit explains why it was lowered.
 */
export function QuantityStepper({
  value,
  max,
  onChange,
  disabled = false,
  className,
  size = "md",
  itemLabel,
  busy = false,
}: QuantityStepperProps) {
  const inputId = useId();
  const messageId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const suffix = itemLabel ? ` of ${itemLabel}` : "";
  const compact = size === "sm";

  const commit = (raw: string) => {
    setDraft(null);
    const parsed = Number.parseInt(raw, 10);
    const next = clampQuantity(parsed, max);
    if (Number.isFinite(parsed) && parsed > max) {
      setMessage(`Only ${max} available`);
    } else if (!Number.isFinite(parsed) || parsed < 1) {
      setMessage("Quantity must be at least 1");
    } else {
      setMessage(null);
    }
    onChange(next);
  };

  const step = (delta: number) => {
    setDraft(null);
    setMessage(null);
    onChange(clampQuantity(value + delta, max));
  };

  const buttonClass = cn(
    "flex items-center justify-center rounded-full text-brand-700 transition-colors disabled:text-subtle disabled:hover:bg-transparent",
    compact ? "size-8 hover:bg-surface" : "size-11 hover:bg-lavender",
  );

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="sr-only">
        {`Quantity${suffix}`}
      </label>
      <div
        aria-busy={busy || undefined}
        className={cn(
          "flex w-fit items-center rounded-full has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-brand-500",
          compact ? "h-10 bg-lavender p-1" : "h-14 border border-line-strong bg-surface p-1 shadow-soft",
          disabled && "opacity-55",
        )}
      >
        <button
          type="button"
          onClick={() => step(-1)}
          disabled={disabled || value <= 1}
          aria-label={`Decrease quantity${suffix}`}
          aria-controls={inputId}
          className={buttonClass}
        >
          <Minus aria-hidden="true" className="size-4" />
        </button>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          step={1}
          value={draft ?? String(value)}
          disabled={disabled}
          aria-describedby={message ? messageId : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={(event) => commit(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget.value);
            }
          }}
          className={cn(
            "[appearance:textfield] bg-transparent text-center font-bold text-ink outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            compact ? "w-9 text-sm" : "w-10 text-base",
          )}
        />
        <button
          type="button"
          onClick={() => step(1)}
          disabled={disabled || value >= max}
          aria-label={`Increase quantity${suffix}`}
          aria-controls={inputId}
          className={buttonClass}
        >
          <Plus aria-hidden="true" className="size-4" />
        </button>
      </div>
      <p
        id={messageId}
        aria-live="polite"
        className={cn("px-2 text-xs font-medium text-warning", !compact && "min-h-4")}
      >
        {message}
      </p>
    </div>
  );
}
