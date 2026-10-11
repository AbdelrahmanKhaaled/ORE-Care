"use client";

import { Toaster as Sonner } from "sonner";

/** Toasts styled as the app's soft white cards with a tinted icon. */
export function Toaster() {
  return (
    <Sonner
      position="top-center"
      offset={{ top: 88 }}
      mobileOffset={{ top: 80 }}
      closeButton
      richColors={false}
      toastOptions={{
        classNames: {
          toast:
            "!rounded-card !border !border-line !bg-surface !text-ink !shadow-float !font-sans !gap-3 !px-4 !py-3.5",
          title: "!text-sm !font-semibold",
          description: "!text-[0.8125rem] !text-muted",
          success: "[&_[data-icon]]:!text-success",
          error: "[&_[data-icon]]:!text-danger",
          info: "[&_[data-icon]]:!text-brand-600",
          closeButton: "!border-line !bg-surface !text-muted",
        },
      }}
    />
  );
}
