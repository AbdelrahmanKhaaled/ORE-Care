import type { PermissionChanges, PermissionModuleGroup } from "../types/permission.types";

/** Display order of modules; modules not listed keep their backend order at the end. */
const MODULE_ORDER = [
  "DASHBOARD",
  "PRODUCTS",
  "CATEGORIES",
  "BRANDS",
  "ORDERS",
  "INVENTORY",
  "USERS",
  "REVIEWS",
  "LOYALTY",
  "COUPONS",
  "ANALYTICS",
  "NOTIFICATIONS",
];

export function sortModules(catalog: PermissionModuleGroup[]): PermissionModuleGroup[] {
  const rank = (code: string) => {
    const index = MODULE_ORDER.indexOf(code);
    return index === -1 ? MODULE_ORDER.length : index;
  };
  return catalog
    .map((group, index) => ({ group, index }))
    .sort((a, b) => rank(a.group.code) - rank(b.group.code) || a.index - b.index)
    .map(({ group }) => group);
}

export function catalogCodes(catalog: PermissionModuleGroup[]): Set<string> {
  return new Set(catalog.flatMap((group) => group.permissions.map((permission) => permission.code)));
}

export function permissionNames(catalog: PermissionModuleGroup[]): Map<string, { name: string; module: string }> {
  return new Map(
    catalog.flatMap((group) => group.permissions.map((p) => [p.code, { name: p.name, module: group.module }] as const))
  );
}

export function diffPermissions(baseline: ReadonlySet<string>, selected: ReadonlySet<string>): PermissionChanges {
  return {
    added: [...selected].filter((code) => !baseline.has(code)).sort(),
    removed: [...baseline].filter((code) => !selected.has(code)).sort(),
  };
}

export function hasChanges(changes: PermissionChanges): boolean {
  return changes.added.length > 0 || changes.removed.length > 0;
}
