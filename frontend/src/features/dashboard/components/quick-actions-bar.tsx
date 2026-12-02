"use client";

import Link from "next/link";
import { BarChart3Icon, BoxesIcon, PackageIcon, RefreshCwIcon, ShoppingBagIcon, StarIcon, type LucideIcon } from "lucide-react";
import { buttonVariants } from "@/design-system/components/buttons";
import { usePermissionChecker } from "@/features/permissions/hooks/use-my-permissions";
import type { Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const ACTIONS: Array<{
  href: string;
  label: string;
  icon: LucideIcon;
  variant: "primary" | "outline" | "violetOutline";
  permission: Permission;
}> = [
  { href: "/products", label: "Browse products", icon: PackageIcon, variant: "primary", permission: "products.view" },
  { href: "/inventory", label: "Check stock", icon: BoxesIcon, variant: "outline", permission: "inventory.view" },
  { href: "/erp-sync", label: "ERP sync", icon: RefreshCwIcon, variant: "outline", permission: "erp.view" },
  { href: "/orders", label: "Manage orders", icon: ShoppingBagIcon, variant: "outline", permission: "orders.view" },
  { href: "/reviews", label: "Moderate reviews", icon: StarIcon, variant: "outline", permission: "reviews.moderate" },
  { href: "/analytics", label: "View analytics", icon: BarChart3Icon, variant: "violetOutline", permission: "analytics.view" },
];

export function QuickActionsBar() {
  const can = usePermissionChecker();
  const actions = ACTIONS.filter((action) => can(action.permission));
  if (actions.length === 0) return null;

  return (
    <nav
      aria-label="Quick actions"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-card p-3 shadow-xs"
    >
      <span className="mr-1 hidden text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground md:inline">
        Quick actions
      </span>
      {actions.map(({ href, label, icon: Icon, variant }) => (
        <Link key={href} href={href} className={cn(buttonVariants({ variant, size: "xs" }))}>
          <Icon className="size-3.5" aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
