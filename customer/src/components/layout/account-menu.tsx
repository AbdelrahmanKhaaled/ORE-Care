"use client";

import { ChevronDown, Heart, LogOut, MapPin, Package, UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { firstNameOf, initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const MENU_LINKS = [
  { href: "/account", label: "My account", icon: UserRound },
  { href: "/orders", label: "My orders", icon: Package },
  { href: "/wishlist", label: "Wishlist", icon: Heart },
  { href: "/account/addresses", label: "Addresses", icon: MapPin },
] as const;

export function Avatar({ name, className }: { name: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-sm font-bold text-white ring-2 ring-white",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Header auth area: sign-in actions for guests, an avatar menu for customers. */
export function AccountMenu() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const { logout, pending } = useLogout();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (status === "unknown") {
    return <Skeleton className="h-10 w-28 rounded-full" />;
  }

  if (status !== "authenticated" || !user) {
    return (
      <div className="flex items-center gap-2">
        <ButtonLink href="/login" variant="ghost" size="sm">
          Sign in
        </ButtonLink>
        <ButtonLink href="/signup" size="sm" className="hidden sm:inline-flex">
          Create account
        </ButtonLink>
      </div>
    );
  }

  const firstName = firstNameOf(user.fullName);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pr-3 pl-1 text-sm font-semibold text-ink shadow-soft transition-colors hover:border-brand-200"
      >
        <Avatar name={user.fullName} className="size-8" />
        <span className="hidden max-w-28 truncate md:inline">{firstName ?? "My account"}</span>
        <ChevronDown aria-hidden="true" className={cn("size-4 text-muted transition-transform", open && "rotate-180")} />
        <span className="sr-only">Open account menu</span>
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 origin-top-right animate-scale-in rounded-card border border-line bg-surface p-2 shadow-float"
        >
          <div className="flex items-center gap-3 rounded-sm px-3 py-3">
            <Avatar name={user.fullName} />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-ink">{firstName ? user.fullName : "Welcome to ORÈ"}</p>
              <p className="truncate text-xs text-muted">{user.phoneE164}</p>
            </div>
          </div>
          <div className="my-1 h-px bg-line" />
          {MENU_LINKS.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              role="menuitem"
              href={href}
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-medium text-ink-soft transition-colors hover:bg-lavender hover:text-brand-700"
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </Link>
          ))}
          <button
            role="menuitem"
            type="button"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              void logout();
            }}
            className="flex w-full items-center gap-3 rounded-sm px-3 py-2.5 text-sm font-medium text-danger transition-colors hover:bg-danger-soft disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="size-4" />
            Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}
