import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Shared field chrome so inputs, the phone box and OTP cells look like one family. */
export const fieldSurface =
  "rounded-field border border-line-strong bg-surface text-ink shadow-[0_1px_2px_rgb(31_29_43/0.03)] transition-[border-color,box-shadow,background-color] duration-200 hover:border-brand-300 focus-within:border-brand-500 focus-within:shadow-[0_0_0_4px_rgb(115_90_228/0.14)] has-[[aria-invalid=true]]:border-danger has-[[aria-invalid=true]]:shadow-[0_0_0_4px_rgb(220_60_69/0.1)]";

interface InputProps extends ComponentProps<"input"> {
  leading?: ReactNode;
  trailing?: ReactNode;
  containerClassName?: string;
}

export function Input({ className, containerClassName, leading, trailing, ...props }: InputProps) {
  return (
    <div className={cn(fieldSurface, "flex h-13 items-center gap-3 px-4", containerClassName)}>
      {leading ? <span className="flex shrink-0 text-subtle [&_svg]:size-5">{leading}</span> : null}
      <input
        className={cn(
          "h-full w-full min-w-0 bg-transparent text-[0.9375rem] text-ink outline-none placeholder:text-subtle disabled:cursor-not-allowed disabled:opacity-60",
          className,
        )}
        {...props}
      />
      {trailing ? <span className="flex shrink-0 text-subtle [&_svg]:size-5">{trailing}</span> : null}
    </div>
  );
}
