"use client";

import { NavItem } from "@/components/layout/nav-item";
import { Skeleton } from "@/components/ui/skeleton";
import type { NavLink } from "@/config/navigation";
import { useCategories } from "@/features/catalog/hooks/use-catalog";
import { categoryHref } from "@/features/catalog/lib/catalog-routes";

const ALL_CATEGORIES: NavLink = { label: "All categories", href: "/categories", ready: true };

interface CategoryNavLinksProps {
  className?: string;
  onNavigate?: () => void;
  limit?: number;
}

/** `<li>` items for the live categories plus "All categories"; on failure only the latter remains. */
export function CategoryNavLinks({ className, onNavigate, limit = 6 }: CategoryNavLinksProps) {
  const categories = useCategories();
  const links: NavLink[] = [
    ...(categories.data ?? []).slice(0, limit).map((category) => ({
      label: category.name,
      href: categoryHref(category.slug),
      ready: true,
    })),
    ALL_CATEGORIES,
  ];

  return (
    <>
      {categories.isPending
        ? Array.from({ length: 4 }, (_, index) => (
            <li key={`loading-${index}`} aria-hidden="true" className="py-2">
              <Skeleton className="h-4 w-28" />
            </li>
          ))
        : null}
      {links.map((link) => (
        <li key={link.href}>
          <NavItem link={link} onNavigate={onNavigate} className={className} />
        </li>
      ))}
    </>
  );
}
