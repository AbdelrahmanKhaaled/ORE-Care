"use client";

import { BadgePercent, ChevronRight, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { Logo } from "@/components/brand/logo";
import { CategoryNavLinks } from "@/components/layout/category-nav-links";
import { NavItem } from "@/components/layout/nav-item";
import { Button, ButtonLink } from "@/components/ui/button";
import {
  AI_ANALYSIS_HREF,
  CATEGORY_COLUMN_TITLE,
  CONCERN_LINKS,
  DEALS_LINK,
  PRIMARY_LINKS,
  SHOP_COLUMNS,
} from "@/config/navigation";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { useAuthStore } from "@/stores/auth.store";

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
}

/** Full-height navigation sheet for phones and tablets; a native modal dialog keeps focus trapped. */
export function MobileDrawer({ open, onClose }: MobileDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const status = useAuthStore((state) => state.status);
  const { logout, pending } = useLogout();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Menu"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-0 h-dvh max-h-none w-[min(24rem,88vw)] max-w-none bg-transparent p-0 backdrop:bg-ink/35 backdrop:backdrop-blur-sm open:animate-[fade-in_0.25s_ease-out]"
    >
      <div className="flex h-full flex-col overflow-y-auto rounded-r-panel bg-surface shadow-float">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <Logo size="sm" href="/" />
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close menu">
            <X aria-hidden="true" />
          </Button>
        </div>

        <nav aria-label="Mobile" className="flex flex-1 flex-col gap-7 px-5 py-6">
          <Link
            href={AI_ANALYSIS_HREF}
            onClick={onClose}
            className="flex items-center gap-3 rounded-card bg-brand-gradient p-4 text-white shadow-glow"
          >
            <span className="flex size-10 items-center justify-center rounded-full bg-white/20">
              <Sparkles aria-hidden="true" className="size-5" />
            </span>
            <span className="flex flex-col">
              <span className="text-sm font-bold">AI skin analysis</span>
              <span className="text-xs text-white/80">Find your routine in 3 steps</span>
            </span>
          </Link>

          <Link
            href={DEALS_LINK.href}
            onClick={onClose}
            className="-mt-3 flex items-center gap-3 rounded-card border border-brand-200 bg-lavender px-4 py-3 text-ink transition-colors hover:border-brand-300"
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-surface text-brand-600 shadow-xs">
              <BadgePercent aria-hidden="true" className="size-4.5" />
            </span>
            <span className="flex flex-1 flex-col">
              <span className="text-[0.9375rem] font-bold">{DEALS_LINK.label}</span>
              <span className="text-xs text-muted">Today&apos;s best beauty offers</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-4 text-brand-600" />
          </Link>

          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{CATEGORY_COLUMN_TITLE}</h2>
            <ul className="flex flex-col">
              <CategoryNavLinks onNavigate={onClose} className="flex items-center py-2.5 text-[0.9375rem] font-medium text-ink" />
            </ul>
          </section>

          {SHOP_COLUMNS.map((column) => (
            <section key={column.title} className="flex flex-col gap-2">
              <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{column.title}</h2>
              <ul className="flex flex-col">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <NavItem link={link} onNavigate={onClose} className="flex items-center py-2.5 text-[0.9375rem] font-medium text-ink" />
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <section className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">Shop by concern</h2>
            <ul className="flex flex-wrap gap-2">
              {CONCERN_LINKS.map(({ icon: Icon, ...link }) => (
                <li key={link.label}>
                  <NavItem
                    link={link}
                    onNavigate={onClose}
                    className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-2 text-[0.8125rem] font-semibold text-ink-soft"
                  >
                    <Icon aria-hidden="true" className="size-4 text-brand-600" />
                    {link.label}
                  </NavItem>
                </li>
              ))}
            </ul>
          </section>

          <ul className="flex flex-col border-t border-line pt-4">
            {PRIMARY_LINKS.filter((link) => link !== DEALS_LINK).map((link) => (
              <li key={link.label}>
                <NavItem link={link} onNavigate={onClose} className="flex items-center py-2.5 text-[0.9375rem] font-semibold text-ink" />
              </li>
            ))}
          </ul>
        </nav>

        <div className="sticky bottom-0 flex flex-col gap-2.5 border-t border-line bg-surface px-5 py-5">
          {status === "authenticated" ? (
            <>
              <ButtonLink href="/account" variant="secondary" block onClick={onClose}>
                My account
              </ButtonLink>
              <Button
                variant="ghost"
                block
                loading={pending}
                onClick={() => {
                  onClose();
                  void logout();
                }}
              >
                Sign out
              </Button>
            </>
          ) : (
            <>
              <ButtonLink href="/signup" block onClick={onClose}>
                Create account
              </ButtonLink>
              <ButtonLink href="/login" variant="outline" block onClick={onClose}>
                Sign in
              </ButtonLink>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
