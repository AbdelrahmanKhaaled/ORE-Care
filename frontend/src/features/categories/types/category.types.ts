import type { CategoryItem } from "@/types/admin";

export type CategoryStatusFilter = "" | "active" | "hidden";

export interface CategoryFilterValues {
  search: string;
  status: CategoryStatusFilter;
}

/** A category placed in depth-first tree order. */
export interface CategoryTreeOption {
  category: CategoryItem;
  depth: number;
}
