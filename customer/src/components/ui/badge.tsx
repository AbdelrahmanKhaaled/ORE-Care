import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/**
 * Badges from the app: indigo "% OFF" tags, amber "Save 22%", pink deal tags and the
 * Preparing / On The Way / Delivered order status pills.
 */
export const badgeVariants = cva(
  "inline-flex items-center gap-1 whitespace-nowrap font-semibold leading-none [&_svg]:size-3.5",
  {
    variants: {
      tone: {
        brand: "bg-brand-600 text-white",
        soft: "bg-brand-100 text-brand-700",
        success: "bg-success-soft text-success",
        warning: "bg-warning-soft text-warning",
        info: "bg-info-soft text-info",
        danger: "bg-danger-soft text-danger",
        deal: "bg-deal text-white",
        outline: "border border-line-strong bg-surface text-ink-soft",
        glass: "border border-white/40 bg-white/20 text-white backdrop-blur-md",
      },
      size: {
        sm: "rounded-full px-2.5 py-1 text-[0.6875rem]",
        md: "rounded-full px-3 py-1.5 text-xs",
      },
      shape: {
        pill: "",
        /** The product-card corner tag: square top-left, rounded elsewhere. */
        tag: "rounded-none rounded-br-xl rounded-tl-[inherit]",
      },
    },
    defaultVariants: { tone: "soft", size: "md", shape: "pill" },
  },
);

export interface BadgeProps extends ComponentProps<"span">, VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, size, shape, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size, shape }), className)} {...props} />;
}
