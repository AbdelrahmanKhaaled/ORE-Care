"use client";

import Link from "next/link";
import { BarChart3Icon, BoxesIcon, PackagePlusIcon, ShoppingBagIcon, StarIcon, type LucideIcon } from "lucide-react";
import { buttonVariants } from "@/design-system/components/buttons";
import { cn } from "@/lib/utils";

const ACTIONS: Array<{
  href: string;
  label: string;
  icon: LucideIcon;
  variant: "primary" | "outline" | "violetOutline";
}> = [
  { href: "/products", label: "Add product", icon: PackagePlusIcon, variant: "primary" },
  { href: "/inventory", label: "Adjust stock", icon: BoxesIcon, variant: "outline" },
  { href: "/orders", label: "Manage orders", icon: ShoppingBagIcon, variant: "outline" },
  { href: "/reviews", label: "Moderate reviews", icon: StarIcon, variant: "outline" },
  { href: "/analytics", label: "View analytics", icon: BarChart3Icon, variant: "violetOutline" },
];

export function QuickActionsBar() {
  return (
    <nav
      aria-label="Quick actions"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-card p-3 shadow-xs"
    >
      <span className="mr-1 hidden text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground md:inline">
        Quick actions
      </span>
      {ACTIONS.map(({ href, label, icon: Icon, variant }) => (
        <Link key={href} href={href} className={cn(buttonVariants({ variant, size: "xs" }))}>
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
