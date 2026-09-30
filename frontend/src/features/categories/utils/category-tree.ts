import type { CategoryInput } from "@/services/api/catalog.api";
import type { CategoryItem } from "@/types/admin";
import type { CategoryFormValues, CategoryTreeOption } from "../types/category.types";

/**
 * Orders categories depth-first (siblings by sort order, then name). Categories whose parent
 * is not in the list are treated as roots so nothing disappears from the picker.
 */
export function buildCategoryTree(categories: CategoryItem[]): CategoryTreeOption[] {
  const ids = new Set(categories.map((c) => c.id));
  const children = new Map<string | null, CategoryItem[]>();
  for (const category of categories) {
    const key = category.parentId && ids.has(category.parentId) ? category.parentId : null;
    children.set(key, [...(children.get(key) ?? []), category]);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  const result: CategoryTreeOption[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const category of children.get(parentId) ?? []) {
      if (visited.has(category.id)) continue;
      visited.add(category.id);
      result.push({ category, depth });
      walk(category.id, depth + 1);
    }
  };
  walk(null, 0);
  return result;
}

/** The category itself plus every descendant: none of these can become its parent. */
export function getSelfAndDescendantIds(categories: CategoryItem[], categoryId: string): Set<string> {
  const result = new Set<string>([categoryId]);
  let added = true;
  while (added) {
    added = false;
    for (const category of categories) {
      if (category.parentId && result.has(category.parentId) && !result.has(category.id)) {
        result.add(category.id);
        added = true;
      }
    }
  }
  return result;
}

/** Ancestor names from the root down to the direct parent, e.g. ["Skincare", "Face"]. */
export function getCategoryPath(categories: CategoryItem[], category: CategoryItem): string[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const path: string[] = [];
  let current = category.parentId ? byId.get(category.parentId) : undefined;
  while (current && path.length < 50) {
    path.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return path;
}

export function emptyCategoryForm(): CategoryFormValues {
  return { name: "", slug: "", description: "", imageUrl: "", parentId: "", isActive: true, sortOrder: "0" };
}

export function categoryToFormValues(category: CategoryItem): CategoryFormValues {
  return {
    name: category.name,
    slug: category.slug,
    description: category.description ?? "",
    imageUrl: category.imageUrl ?? "",
    parentId: category.parentId ?? "",
    isActive: category.isActive,
    sortOrder: String(category.sortOrder),
  };
}

export function toCategoryPayload(values: CategoryFormValues): CategoryInput {
  return {
    name: values.name.trim(),
    ...(values.slug.trim() ? { slug: values.slug.trim() } : {}),
    description: values.description.trim() || null,
    imageUrl: values.imageUrl.trim() || null,
    parentId: values.parentId || null,
    isActive: values.isActive,
    sortOrder: Number(values.sortOrder),
  };
}
