"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { NavItem } from "@/components/layout/nav-item";
import type { NavLink } from "@/config/navigation";
import { cn } from "@/lib/utils";

const HOVER_CLOSE_DELAY_MS = 140;

/** Small desktop dropdown for a handful of links: opens on hover or click, closes on Escape or outside click. */
export function NavDropdown({ label, links }: { label: string; links: NavLink[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedByHover = useRef(false);

  function cancelClose() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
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

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelClose();
        if (!open) openedByHover.current = true;
        setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        cancelClose();
        closeTimer.current = setTimeout(() => {
          openedByHover.current = false;
          setOpen(false);
        }, HOVER_CLOSE_DELAY_MS);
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
      <div id={panelId} hidden={!open} className="absolute top-full left-0 z-40 pt-2">
        <ul className="w-64 animate-fade-in rounded-card border border-line bg-surface p-2 shadow-float">
          {links.map((link) => (
            <li key={link.label}>
              <NavItem
                link={link}
                onNavigate={() => setOpen(false)}
                className="flex flex-col rounded-sm px-3 py-2.5 transition-colors hover:bg-lavender"
              >
                <span className="text-sm font-semibold text-ink">{link.label}</span>
                {link.description ? <span className="text-xs text-muted">{link.description}</span> : null}
              </NavItem>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
