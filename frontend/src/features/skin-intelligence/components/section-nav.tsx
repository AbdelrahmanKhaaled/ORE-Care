"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LocalizedArea } from "@/features/product-intelligence/language";
import { usePermissionChecker } from "@/features/permissions/hooks/use-my-permissions";
import { requiredPermission } from "@/lib/route-permissions";
import { cn } from "@/lib/utils";
import type { PageKey } from "../copy";
import { useIntelligenceCopy } from "./shared";

const BASE = "/skin-intelligence";
export const PAGE_PATHS: Record<PageKey, string> = {
  overview: BASE, library: `${BASE}/library`, readiness: `${BASE}/readiness`, approvals: `${BASE}/approvals`, questionnaire: `${BASE}/questionnaire`, routines: `${BASE}/routines`, routineAnalytics: `${BASE}/routine-analytics`,
  recommendations: `${BASE}/recommendations`, recommendationAnalytics: `${BASE}/recommendation-analytics`, health: `${BASE}/health`, history: `${BASE}/history`,
};

/** Only the pages this admin may open. The rules are the ones that guard the pages. */
export function SectionNav() {
  const { copy } = useIntelligenceCopy();
  const pathname = usePathname()?.replace(/\/$/, "");
  const can = usePermissionChecker();
  const pages = (Object.entries(PAGE_PATHS) as Array<[PageKey, string]>).filter(([, path]) => {
    const permission = requiredPermission(path);
    return permission === null || can(permission);
  });
  // The row is wider than most screens: the open page must not be hidden behind its edge.
  const current = React.useRef<HTMLAnchorElement>(null);
  // In braces on purpose: newer browsers return a promise here, which React would take for a clean-up function.
  React.useEffect(() => {
    void current.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [pathname, copy, pages.length]);
  return (
    <LocalizedArea>
      <nav aria-label={copy.nav.label} className="flex gap-1 overflow-x-auto border-b border-border">
        {pages.map(([key, path]) => {
          const active = pathname === path;
          return (
            <Link
              key={key}
              href={path}
              ref={active ? current : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                "whitespace-nowrap border-b-2 px-3 py-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {copy.nav[key]}
            </Link>
          );
        })}
      </nav>
    </LocalizedArea>
  );
}
