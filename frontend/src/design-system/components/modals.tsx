"use client";

import * as React from "react";
import { XIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Escape to close, body scroll lock, and focus moved into the surface then restored on close. */
function useOverlayBehavior(isOpen: boolean, onClose: () => void) {
  const surfaceRef = React.useRef<HTMLDivElement>(null);
  const onCloseRef = React.useRef(onClose);

  React.useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  React.useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    surfaceRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  return surfaceRef;
}

function CloseButton({ onClose, label = "Close" }: { onClose: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <XIcon className="size-4" aria-hidden="true" />
    </button>
  );
}

export interface ModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: "sm" | "md" | "lg" | "xl" | "2xl" | "4xl";
  /** Accessible name of the close button, for screens in another language. */
  closeLabel?: string;
}

export function ModalDialog({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = "md",
  closeLabel,
}: ModalDialogProps) {
  const surfaceRef = useOverlayBehavior(isOpen, onClose);
  const titleId = React.useId();
  const descriptionId = React.useId();

  if (!isOpen) return null;

  const maxWidthClass = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "4xl": "max-w-4xl",
  }[maxWidth];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          "relative z-10 flex max-h-[calc(100svh-2rem)] w-full flex-col rounded-2xl border border-border bg-card p-6 shadow-xl outline-none transition-all duration-200 animate-in zoom-in-95",
          maxWidthClass
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/80 pb-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          <CloseButton onClose={onClose} label={closeLabel} />
        </div>

        <div className="my-5 min-h-0 flex-1 overflow-y-auto pr-1">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border/80 pt-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface SlideOverProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function SlideOver({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
}: SlideOverProps) {
  const surfaceRef = useOverlayBehavior(isOpen, onClose);
  const titleId = React.useId();
  const descriptionId = React.useId();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={surfaceRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className="relative z-10 flex h-full w-full max-w-md flex-col justify-between border-l border-border bg-card shadow-2xl outline-none transition-all duration-300 animate-in slide-in-from-right sm:max-w-lg"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border p-5">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-base font-semibold text-foreground">{title}</h2>
            {description && (
              <p id={descriptionId} className="mt-0.5 text-xs text-muted-foreground">{description}</p>
            )}
          </div>
          <CloseButton onClose={onClose} />
        </div>

        <div className="flex-1 overflow-y-auto p-5">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2.5 border-t border-border bg-muted/20 p-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
