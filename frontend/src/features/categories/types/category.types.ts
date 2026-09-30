import type { z } from "zod";
import type { categoryFormSchema } from "../schemas/category.schema";
import type { CategoryItem } from "@/types/admin";

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export type CategoryStatusFilter = "" | "active" | "hidden";

export interface CategoryFilterValues {
  search: string;
  status: CategoryStatusFilter;
}

/** A category placed in depth-first tree order, for indented parent pickers. */
export interface CategoryTreeOption {
  category: CategoryItem;
  depth: number;
}
