"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useCart } from "@/features/cart/hooks/use-cart";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const MAX_BADGE = 99;

/** Live item count from the cached cart; every cart mutation writes the server's cart back to it. */
export function useCartCount(): { count: number; label: string } {
  const cart = useCart();
  const count = cart.data?.summary.totalItems ?? 0;
  return { count, label: cart.data ? `Cart, ${formatCount(count, "item")}` : "Cart" };
}

export function CartCountBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute flex h-5 min-w-5 animate-scale-in items-center justify-center rounded-full bg-brand-gradient px-1 text-[0.6875rem] font-bold text-white ring-2 ring-surface",
        className,
      )}
    >
      {count > MAX_BADGE ? `${MAX_BADGE}+` : count}
    </span>
  );
}

/** Header cart link with the item count, for signed-in customers. */
export function CartIndicator() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  const pathname = usePathname();
  const { count, label } = useCartCount();

  if (!authenticated) return null;

  const current = pathname === "/cart";

  return (
    <Link
      href="/cart"
      aria-label={label}
      aria-current={current ? "page" : undefined}
      title="Your cart"
      className={cn(
        "relative flex size-10 items-center justify-center rounded-full border bg-surface text-brand-700 shadow-soft transition-colors hover:border-brand-300 hover:bg-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        current ? "border-brand-400" : "border-line",
      )}
    >
      <ShoppingBag aria-hidden="true" className="size-4.5" />
      <CartCountBadge count={count} className="-top-1 -right-1" />
    </Link>
  );
}
