"use client";

import { ArrowRight, ChevronDown, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { CategoryNavLinks } from "@/components/layout/category-nav-links";
import { NavItem } from "@/components/layout/nav-item";
import { AI_ANALYSIS_HREF, CATEGORY_COLUMN_TITLE, CONCERN_LINKS, SHOP_COLUMNS } from "@/config/navigation";
import { cn } from "@/lib/utils";

const HOVER_CLOSE_DELAY_MS = 140;
const columnLinkClass =
  "flex items-center rounded-xs py-1.5 text-[0.9375rem] font-medium text-ink-soft transition-colors hover:text-brand-700";

/** Desktop shop mega navigation: categories, discovery links, skin concerns and the AI feature card. */
export function MegaMenu({ label = "Shop" }: { label?: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A mouse click lands right after the hover that opened the panel; it must not close it again.
  const openedByHover = useRef(false);

  function cancelClose() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(() => {
      openedByHover.current = false;
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  }

  useEffect(() => cancelClose, []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div
      ref={rootRef}
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelClose();
        if (!open) openedByHover.current = true;
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") scheduleClose();
      }}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (openedByHover.current) {
            openedByHover.current = false;
            return;
          }
          setOpen((value) => !value);
        }}
        className={cn(
          "flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[0.9375rem] font-semibold transition-colors xl:px-4",
          open ? "bg-lavender text-brand-700" : "text-ink-soft hover:bg-lavender hover:text-brand-700",
        )}
      >
        {label}
        <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform duration-200", open && "rotate-180")} />
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="absolute inset-x-0 top-full z-40 border-t border-line bg-surface shadow-float"
      >
        <div className="container-page grid animate-fade-in grid-cols-12 gap-8 py-9">
          <div className="col-span-2 flex flex-col gap-4">
            <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{CATEGORY_COLUMN_TITLE}</p>
            <ul className="flex flex-col gap-1">
              <CategoryNavLinks onNavigate={close} className={columnLinkClass} />
            </ul>
          </div>
          {SHOP_COLUMNS.map((column) => (
            <div key={column.title} className="col-span-2 flex flex-col gap-4">
              <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">{column.title}</p>
              <ul className="flex flex-col gap-1">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <NavItem link={link} onNavigate={close} className={columnLinkClass} />
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="col-span-5 flex flex-col gap-4">
            <p className="text-xs font-semibold tracking-[0.14em] text-muted uppercase">Shop by concern</p>
            <ul className="grid grid-cols-2 gap-2.5">
              {CONCERN_LINKS.map(({ icon: Icon, ...link }) => (
                <li key={link.label}>
                  <NavItem
                    link={link}
                    onNavigate={close}
                    className="flex items-center gap-3 rounded-sm border border-line bg-surface p-2.5 text-sm font-semibold text-ink transition-[border-color,box-shadow] hover:border-brand-200 hover:shadow-soft"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xs bg-lavender text-brand-600">
                      <Icon aria-hidden="true" className="size-4.5" />
                    </span>
                    <span className="min-w-0 flex-1">{link.label}</span>
                  </NavItem>
                </li>
              ))}
            </ul>
          </div>

          <Link
            href={AI_ANALYSIS_HREF}
            onClick={close}
            className="group relative col-span-3 flex flex-col justify-between overflow-hidden rounded-panel bg-brand-gradient-deep p-6 text-white shadow-glow"
          >
            <span aria-hidden="true" className="absolute -top-16 -right-10 size-48 rounded-full bg-white/15 blur-2xl" />
            <span aria-hidden="true" className="absolute -bottom-20 left-10 size-40 rounded-full bg-violet-accent/40 blur-3xl" />
            <span className="relative inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide backdrop-blur-md">
              <Sparkles aria-hidden="true" className="size-3.5" />
              AI skin analysis
            </span>
            <div className="relative mt-6 flex flex-col gap-2">
              <p className="font-display text-[1.75rem] leading-tight font-semibold">Your skin, understood in three steps.</p>
              <p className="text-sm text-white/80">Tell us your skin type, goals and concerns for a routine made for you.</p>
            </div>
            <span className="relative mt-6 inline-flex items-center gap-2 text-sm font-semibold">
              Discover how it works
              <ArrowRight aria-hidden="true" className="size-4 transition-transform duration-200 group-hover:translate-x-1" />
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}
