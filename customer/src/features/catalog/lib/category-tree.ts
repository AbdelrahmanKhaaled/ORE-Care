import { arabicName, displayName } from "@/features/catalog/lib/localized-text";
import type { CategoryTreeNode } from "@/types/catalog";

export interface FlatCategory {
  category: CategoryTreeNode;
  depth: number;
  /** Display names from the root down to this category. */
  path: string[];
}

/** Depth-first walk of the ERP category tree, parents before their children, in the backend's order. */
export function flattenCategoryTree(tree: CategoryTreeNode[] | undefined): FlatCategory[] {
  const result: FlatCategory[] = [];
  const walk = (nodes: CategoryTreeNode[], depth: number, path: string[]) => {
    for (const node of nodes) {
      const nodePath = [...path, displayName(node)];
      result.push({ category: node, depth, path: nodePath });
      walk(node.children ?? [], depth + 1, nodePath);
    }
  };
  walk(tree ?? [], 0, []);
  return result;
}

/** Filter options for every category; subcategories read "Parent › Child" so the hierarchy stays visible. */
export function categoryFilterOptions(tree: CategoryTreeNode[] | undefined): { value: string; label: string }[] {
  return flattenCategoryTree(tree).map(({ category, path }) => ({ value: category.slug, label: path.join(" › ") }));
}

/** Categories whose English, Arabic or display name contains the term (case-insensitive). */
export function searchCategories(tree: CategoryTreeNode[] | undefined, term: string): FlatCategory[] {
  const needle = term.trim().toLowerCase();
  const flat = flattenCategoryTree(tree);
  if (!needle) return flat;
  return flat.filter(({ category }) =>
    [category.name, displayName(category), arabicName(category) ?? "", category.nameAr ?? ""].some((name) =>
      name.toLowerCase().includes(needle),
    ),
  );
}
