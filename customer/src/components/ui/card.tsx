import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** 20px white cards with a hairline border and soft indigo shadow; `interactive` lifts on hover. */
export const cardVariants = cva("rounded-card border transition-[box-shadow,transform,border-color] duration-300 ease-out", {
  variants: {
    tone: {
      surface: "border-line bg-surface shadow-soft",
      lavender: "border-brand-200/70 bg-lavender",
      selected: "border-brand-500 bg-brand-100/70 shadow-soft",
      gradient: "border-transparent bg-brand-gradient text-white shadow-glow",
      outline: "border-line bg-transparent",
    },
    interactive: {
      true: "hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift focus-within:shadow-lift",
    },
    padding: {
      none: "",
      sm: "p-4",
      md: "p-5 sm:p-6",
      lg: "p-6 sm:p-8",
    },
  },
  defaultVariants: { tone: "surface", padding: "md" },
});

export interface CardProps extends ComponentProps<"div">, VariantProps<typeof cardVariants> {}

export function Card({ className, tone, interactive, padding, ...props }: CardProps) {
  return <div className={cn(cardVariants({ tone, interactive, padding }), className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h3">) {
  return <h3 className={cn("text-lg font-bold tracking-tight text-ink", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm leading-relaxed text-muted", className)} {...props} />;
}
