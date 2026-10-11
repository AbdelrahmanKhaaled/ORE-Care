"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { CartCountBadge } from "@/components/layout/cart-indicator";
import { useUnreadNotificationCount } from "@/features/notifications/hooks/use-notifications";
import { NOTIFICATIONS_PATH } from "@/features/notifications/lib/notifications";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

/** Header bell with the unread count, kept live by the realtime notifications socket. */
export function NotificationBell() {
  const authenticated = useAuthStore((state) => state.status === "authenticated");
  const pathname = usePathname();
  const unread = useUnreadNotificationCount();

  if (!authenticated) return null;

  const count = unread.data ?? 0;
  const current = pathname === NOTIFICATIONS_PATH;

  return (
    <Link
      href={NOTIFICATIONS_PATH}
      aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
      aria-current={current ? "page" : undefined}
      title="Notifications"
      className={cn(
        "relative flex size-10 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-lavender hover:text-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        current && "bg-lavender text-brand-600",
      )}
    >
      {/* Keyed by the count so every new notification rings the bell again. */}
      <Bell key={count} aria-hidden="true" className={cn("size-5", count > 0 && "origin-top motion-safe:animate-bell-ring")} />
      <CartCountBadge count={count} className="-top-0.5 -right-0.5" />
    </Link>
  );
}
