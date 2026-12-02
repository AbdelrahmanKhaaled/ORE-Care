"use client";

import { FolderTreeIcon } from "lucide-react";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonList } from "@/components/ui/loading";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { cn } from "@/lib/utils";
import type { CategoryItem } from "@/types/admin";
import { useAllCategories } from "../hooks/use-categories";
import { buildCategoryTree } from "../utils/category-tree";
import { CategoryStatusBadge } from "./category-table";

/** The whole ERP category tree, indented by depth. */
export function CategoryHierarchy({ onView }: { onView: (category: CategoryItem) => void }) {
  const query = useAllCategories();
  const tree = buildCategoryTree(query.data ?? []);

  return (
    <SurfaceCard>
      <CardHeading icon={FolderTreeIcon} title="Hierarchy" tone="violet" description="Parent and sub-categories as defined in INBUCO." />
      <div className="mt-4">
        {query.isPending ? (
          <SkeletonList rows={6} />
        ) : query.error ? (
          <ApiErrorState error={query.error} resource="categories" onRetry={() => void query.refetch()} isRetrying={query.isFetching} compact />
        ) : tree.length === 0 ? (
          <p className="text-xs text-muted-foreground">No categories yet. They appear after an INBUCO synchronisation.</p>
        ) : (
          <ul aria-label="Category hierarchy" className="flex flex-col divide-y divide-border/50 text-xs">
            {tree.map(({ category, depth }) => (
              <li key={category.id}>
                <button
                  type="button"
                  onClick={() => onView(category)}
                  className="flex w-full items-center gap-3 rounded py-2 text-left hover:bg-primary/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  style={{ paddingInlineStart: `${depth * 20 + 4}px` }}
                >
                  <span className={cn("min-w-0 flex-1 truncate text-foreground", depth === 0 && "font-semibold")}>
                    {category.name}
                    {category.erpCode ? <span className="ms-2 font-mono text-[10px] text-muted-foreground">{category.erpCode}</span> : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {category.productCount} {category.productCount === 1 ? "product" : "products"}
                  </span>
                  <CategoryStatusBadge isActive={category.isActive} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SurfaceCard>
  );
}
