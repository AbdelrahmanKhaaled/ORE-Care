"use client";

import { House, LayoutGrid, ShoppingBag, Sparkles, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { CartCountBadge, useCartCount } from "@/components/layout/cart-indicator";
import { SKIN_ANALYSIS_HREF } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const itemClass =
  "flex flex-1 flex-col items-center justify-center gap-1 rounded-full py-1.5 text-[0.6875rem] font-semibold transition-colors";

/** The app's floating tab bar with the raised Skin Analysis button, kept for phones only. */
export function BottomNav() {
  const pathname = usePathname();
  const status = useAuthStore((state) => state.status);
  const accountHref = status === "authenticated" ? "/account" : "/login";
  const { count: cartCount, label: cartLabel } = useCartCount();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 md:hidden"
    >
      <div className="mx-auto flex max-w-md items-center rounded-full border border-line bg-surface/95 px-2 py-1.5 shadow-float backdrop-blur-xl">
        <Link
          href="/"
          aria-current={isActive("/") ? "page" : undefined}
          className={cn(itemClass, isActive("/") ? "text-brand-600" : "text-muted")}
        >
          <House aria-hidden="true" className="size-5" />
          Home
        </Link>
        <Link
          href="/categories"
          aria-current={isActive("/categories") ? "page" : undefined}
          className={cn(itemClass, isActive("/categories") ? "text-brand-600" : "text-muted")}
        >
          <LayoutGrid aria-hidden="true" className="size-5" />
          Categories
        </Link>
        <Link href={SKIN_ANALYSIS_HREF} aria-label="Skin Analysis" className="relative -mt-7 flex flex-1 justify-center">
          <span aria-hidden="true" className="absolute top-0 size-14 animate-pulse-ring rounded-full bg-brand-400/50" />
          <span className="relative flex size-14 items-center justify-center rounded-full bg-brand-gradient text-white shadow-glow ring-4 ring-canvas">
            <Sparkles aria-hidden="true" className="size-6" />
          </span>
        </Link>
        <Link
          href="/cart"
          aria-label={cartLabel}
          aria-current={isActive("/cart") ? "page" : undefined}
          className={cn(itemClass, isActive("/cart") ? "text-brand-600" : "text-muted")}
        >
          <span className="relative">
            <ShoppingBag aria-hidden="true" className="size-5" />
            <CartCountBadge count={cartCount} className="-top-2 -right-3" />
          </span>
          Cart
        </Link>
        <Link
          href={accountHref}
          aria-current={isActive("/account") ? "page" : undefined}
          className={cn(itemClass, isActive("/account") ? "text-brand-600" : "text-muted")}
        >
          <UserRound aria-hidden="true" className="size-5" />
          Account
        </Link>
      </div>
    </nav>
  );
}
