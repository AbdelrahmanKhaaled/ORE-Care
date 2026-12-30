"use client";

import { Heart, Menu, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Logo } from "@/components/brand/logo";
import { AccountMenu } from "@/components/layout/account-menu";
import { BottomNav } from "@/components/layout/bottom-nav";
import { CartIndicator } from "@/components/layout/cart-indicator";
import { MegaMenu } from "@/components/layout/mega-menu";
import { MobileDrawer } from "@/components/layout/mobile-drawer";
import { NavDropdown } from "@/components/layout/nav-dropdown";
import { NavItem } from "@/components/layout/nav-item";
import { NotificationBell } from "@/components/layout/notification-bell";
import { Button, ButtonLink } from "@/components/ui/button";
import { SKIN_LINKS, PRIMARY_LINKS } from "@/config/navigation";
import { useFeatures } from "@/features/recommendations/hooks/use-recommendations";
import { cn } from "@/lib/utils";

const navLinkClass =
  "flex h-10 items-center whitespace-nowrap rounded-full px-3 text-[0.9375rem] font-semibold text-ink-soft transition-colors hover:text-brand-600 xl:px-3.5";

/** Modern floating glass header with announcement banner matching the ORÈ CARE design. */
export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const features = useFeatures();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-full bg-brand-600 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Top Announcement Bar */}
      <div className="relative z-50 w-full border-b border-brand-200/40 bg-[#EBE7FC] py-2 text-xs font-medium text-brand-700">
        <div className="container-page flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-hidden text-ellipsis whitespace-nowrap">
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-brand-600" />
            <span className="truncate">
              Authentic skincare • Your own skin profile • Home delivery • Branch pickup
            </span>
          </div>
          <span className="hidden shrink-0 text-muted sm:inline">
            Free shipping on orders over $50
          </span>
        </div>
      </div>

      {/* Sticky Floating Navbar */}
      <header
        className={cn(
          "sticky top-0 z-40 w-full transition-[padding,background-color] duration-300",
          scrolled ? "py-1.5" : "py-2.5",
        )}
      >
        <div className="container-page">
          <div
            className={cn(
              "flex h-16 items-center justify-between gap-3 rounded-full border bg-white/95 px-4 shadow-[0_4px_24px_-4px_rgba(36,29,94,0.08)] backdrop-blur-md transition-all duration-300 sm:px-6",
              scrolled ? "border-line shadow-soft" : "border-white/80",
            )}
          >
            {/* Mobile Hamburger Menu */}
            <Button
              variant="ghost"
              size="icon"
              className="-ml-2 text-ink lg:hidden"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              <Menu aria-hidden="true" className="size-5" />
            </Button>

            {/* Brand Logo */}
            <Logo href="/" size="md" preload className="max-lg:mx-auto" />

            {/* Desktop Navigation Links */}
            <nav aria-label="Main" className="hidden items-center gap-1 lg:flex xl:gap-1.5">
              <Link
                href="/"
                aria-current={pathname === "/" ? "page" : undefined}
                className={cn(
                  "relative flex h-10 items-center whitespace-nowrap px-3 text-[0.9375rem] font-bold transition-colors xl:px-3.5",
                  pathname === "/"
                    ? "text-brand-600 after:absolute after:bottom-1 after:left-3 after:right-3 after:h-0.5 after:rounded-full after:bg-brand-600"
                    : "text-ink-soft hover:text-brand-600",
                )}
              >
                Home
              </Link>
              <MegaMenu label="Categories" />
              <NavDropdown label="Your Skin" links={SKIN_LINKS.filter(({ feature }) => !feature || features.data?.[feature])} />
              {PRIMARY_LINKS.map((link) => (
                <NavItem key={link.label} link={link} className={navLinkClass} />
              ))}
            </nav>

            {/* Inline Search Bar */}
            <form
              action="/search"
              method="GET"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const input = form.elements.namedItem("q") as HTMLInputElement;
                if (input?.value.trim()) {
                  router.push(`/search?q=${encodeURIComponent(input.value.trim())}`);
                }
              }}
              className="relative hidden items-center lg:flex"
            >
              <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 size-4 text-muted" />
              <input
                type="search"
                name="q"
                placeholder="Search for products, brands..."
                className="h-10 w-44 rounded-full border border-transparent bg-lavender/60 pl-9.5 pr-4 text-xs text-ink placeholder:text-muted transition-all focus:w-56 focus:border-brand-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 xl:w-52 xl:focus:w-60"
              />
            </form>

            {/* Actions: Search (mobile), Wishlist, Notifications, Cart, Account */}
            <div className="flex items-center gap-1 sm:gap-1.5">
              <ButtonLink
                href="/search"
                variant="ghost"
                size="icon"
                aria-label="Search products"
                className="rounded-full text-ink-soft hover:bg-lavender hover:text-brand-600 lg:hidden"
              >
                <Search aria-hidden="true" className="size-5" />
              </ButtonLink>
              <ButtonLink
                href="/wishlist"
                variant="ghost"
                size="icon"
                aria-label="Wishlist"
                className="rounded-full text-ink-soft hover:bg-lavender hover:text-brand-600 max-sm:hidden"
              >
                <Heart aria-hidden="true" className="size-5" />
              </ButtonLink>
              <NotificationBell />
              <CartIndicator />
              <AccountMenu />
            </div>
          </div>
        </div>
      </header>

      <MobileDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />
      <BottomNav />
    </>
  );
}
