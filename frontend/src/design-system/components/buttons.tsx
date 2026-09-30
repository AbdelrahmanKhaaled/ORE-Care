"use client";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 hover:shadow-md",
        violet:
          "bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] text-white shadow-sm hover:from-[#4338CA] hover:to-[#6D28D9] hover:shadow-md",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline:
          "border border-border bg-background hover:bg-muted hover:text-foreground",
        brandOutline:
          "border border-primary/30 text-primary hover:bg-primary/10 hover:border-primary/50",
        violetOutline:
          "border border-[#8B5CF6]/50 text-[#6D28D9] hover:bg-[#8B5CF6]/10 hover:border-[#8B5CF6] dark:text-[#C4B5FD]",
        ghost:
          "text-foreground/80 hover:bg-muted hover:text-foreground",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 shadow-sm",
        dangerOutline:
          "border border-destructive/30 text-destructive hover:bg-destructive/10",
      },
      size: {
        xs: "h-7 px-2.5 text-xs rounded-md",
        sm: "h-8 px-3 text-xs rounded-md",
        md: "h-9 px-4 text-sm",
        lg: "h-10 px-5 text-base",
        icon: "size-9 p-0",
        iconSm: "size-8 p-0 rounded-md",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface BrandButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const BrandButton = React.forwardRef<HTMLButtonElement, BrandButtonProps>(
  ({ className, variant, size, isLoading, leftIcon, rightIcon, children, disabled, type = "button", ...props }, ref) => {
    const isIconOnly = size === "icon" || size === "iconSm";
    return (
      <button
        ref={ref}
        type={type}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || isLoading}
        aria-busy={isLoading || undefined}
        aria-label={props["aria-label"] ?? (isIconOnly ? props.title : undefined)}
        {...props}
      >
        {isLoading ? (
          <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          leftIcon
        )}
        {children}
        {!isLoading && rightIcon}
      </button>
    );
  }
);
BrandButton.displayName = "BrandButton";
