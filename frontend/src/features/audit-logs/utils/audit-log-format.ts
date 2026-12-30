import { humanizeEnum } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import type { AuditLogListQuery } from "@/services/api/audit.api";
import type { AuditChange, AuditFilterValues, AuditJson, AuditLogItem } from "../types/audit-log.types";

/** Modules and actions the backend records today, for the filter selects. */
export const AUDIT_MODULE_ACTIONS: Record<string, readonly string[]> = {
  AUTH: ["ADMIN_LOGIN"],
  PRODUCTS: ["PRODUCT_CREATED", "PRODUCT_UPDATED", "PRODUCT_DELETED"],
  CATEGORIES: ["CATEGORY_CREATED", "CATEGORY_UPDATED", "CATEGORY_DELETED"],
  BRANDS: ["BRAND_CREATED", "BRAND_UPDATED", "BRAND_DELETED"],
  ORDERS: ["ORDER_STATUS_UPDATED", "ORDER_CANCELLED"],
  INVENTORY: ["STOCK_ADJUSTMENT"],
  USERS: ["USER_STATUS_CHANGED", "ADMIN_CREATED", "ADMIN_PERMISSION_UPDATED"],
  REVIEWS: ["REVIEW_MODERATED"],
  COUPONS: ["COUPON_CREATED", "COUPON_UPDATED", "COUPON_ENABLED", "COUPON_DISABLED"],
  PRODUCT_INTELLIGENCE: [
    "INTELLIGENCE_UPDATED", "INTELLIGENCE_BULK_UPDATED", "INTELLIGENCE_BULK_APPLIED", "INTELLIGENCE_RELATIONS_UPDATED", "INTELLIGENCE_SUBMITTED", "INTELLIGENCE_APPROVED", "INTELLIGENCE_REVISION_REQUESTED",
    "INGREDIENT_CREATED", "INGREDIENT_UPDATED", "INGREDIENT_GROUP_CREATED", "INGREDIENT_GROUP_UPDATED", "TAXONOMY_OPTION_CREATED", "TAXONOMY_OPTION_UPDATED", "ROUTINE_STEP_CREATED", "ROUTINE_STEP_UPDATED",
    "COMPATIBILITY_RULE_CREATED", "COMPATIBILITY_RULE_UPDATED", "COMPATIBILITY_RULE_APPROVED", "COMPATIBILITY_RULE_WITHDRAWN", "INTELLIGENCE_TEMPLATE_CREATED", "INTELLIGENCE_TEMPLATE_UPDATED", "ROUTINE_TEMPLATE_SAVED",
  ],
  SKIN_PROFILES: ["SKIN_PROFILE_VIEWED", "SKIN_QUESTIONNAIRE_DRAFT_SAVED", "SKIN_QUESTIONNAIRE_DRAFT_DISCARDED", "SKIN_QUESTIONNAIRE_PUBLISHED"],
  SETTINGS: ["SHIPPING_SETTINGS_UPDATED", "RECOMMENDATION_SETTINGS_UPDATED", "ROUTINE_SETTINGS_UPDATED", "RECOMMENDATION_REFRESH_REQUESTED", "INTELLIGENCE_JOB_RETRIED"],
  ANALYTICS: ["INTELLIGENCE_REPORT_EXPORTED"],
};

export const AUDIT_MODULES = Object.keys(AUDIT_MODULE_ACTIONS);

const ACTION_LABEL: Record<string, string> = {
  ADMIN_LOGIN: "Admin signed in",
  PRODUCT_DELETED: "Product archived",
  STOCK_ADJUSTMENT: "Stock adjusted",
  ADMIN_PERMISSION_UPDATED: "Permissions changed",
  REVIEW_MODERATED: "Review moderated",
  INTELLIGENCE_UPDATED: "Product information changed",
  INTELLIGENCE_BULK_UPDATED: "Product information changed in bulk",
  INTELLIGENCE_BULK_APPLIED: "Bulk change applied",
  INTELLIGENCE_RELATIONS_UPDATED: "Related products changed",
  INTELLIGENCE_SUBMITTED: "Product submitted for review",
  INTELLIGENCE_APPROVED: "Product approved",
  INTELLIGENCE_REVISION_REQUESTED: "Product sent back",
  INTELLIGENCE_REPORT_EXPORTED: "Report exported",
  INTELLIGENCE_JOB_RETRIED: "Task started again",
  RECOMMENDATION_REFRESH_REQUESTED: "Update of the totals requested",
};

export const EMPTY_AUDIT_FILTERS: AuditFilterValues = {
  search: "",
  module: "",
  action: "",
  actor: "",
  from: "",
  to: "",
};

export function actionsForModule(module: string): readonly string[] {
  return module ? (AUDIT_MODULE_ACTIONS[module] ?? []) : Object.values(AUDIT_MODULE_ACTIONS).flat();
}

export function auditActionLabel(action: string): string {
  return ACTION_LABEL[action] ?? humanizeEnum(action);
}

export function auditModuleLabel(module: string): string {
  return humanizeEnum(module);
}

export type AuditTone = "created" | "updated" | "removed" | "neutral";

export function auditActionTone(action: string): AuditTone {
  if (/_(CREATED)$/.test(action)) return "created";
  if (/_(DELETED|CANCELLED)$/.test(action)) return "removed";
  if (/(UPDATED|CHANGED|ADJUSTMENT|MODERATED|ENABLED|DISABLED)$/.test(action)) return "updated";
  return "neutral";
}

export function hasActiveAuditFilters(filters: AuditFilterValues): boolean {
  return Object.values(filters).some((value) => value.trim() !== "");
}

/** Whole UTC days, matching how the backend stores timestamps. */
export function toAuditQuery(
  filters: Omit<AuditFilterValues, "search">,
  search: string
): Omit<AuditLogListQuery, "page" | "limit"> {
  const term = search.trim();
  return {
    ...(term && { search: term }),
    ...(filters.module && { module: filters.module }),
    ...(filters.action && { action: filters.action }),
    ...(filters.actor && { actor: filters.actor }),
    ...(filters.from && { from: `${filters.from}T00:00:00.000Z` }),
    ...(filters.to && { to: `${filters.to}T23:59:59.999Z` }),
  };
}

const ENTITY_ROUTES: Record<string, { path: (id: string) => string; permission: Permission }> = {
  Product: { path: (id) => `/products/${id}`, permission: "products.view" },
  Order: { path: (id) => `/orders/${id}`, permission: "orders.view" },
  User: { path: (id) => `/users/${id}`, permission: "users.view" },
  Coupon: { path: (id) => `/coupons/${id}`, permission: "coupons.view" },
};

/** Dashboard page for the affected record, when one exists. */
export function auditEntityRoute(log: Pick<AuditLogItem, "entityType" | "entityId">) {
  if (!log.entityType || !log.entityId) return null;
  const route = ENTITY_ROUTES[log.entityType];
  return route ? { href: route.path(log.entityId), permission: route.permission } : null;
}

export function auditEntityLabel(log: Pick<AuditLogItem, "entityType" | "entityId">): string {
  if (!log.entityType) return "—";
  const type = log.entityType.replace(/([a-z])([A-Z])/g, "$1 $2");
  return log.entityId ? `${type} · ${log.entityId.slice(0, 8)}` : type;
}

function isRecord(value: unknown): value is Record<string, AuditJson> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Field-by-field comparison of the before/after snapshots. Non-object payloads are
 * shown as a single "value" row.
 */
export function auditChanges(oldValue: AuditJson, newValue: AuditJson): AuditChange[] {
  if (oldValue === null && newValue === null) return [];
  if (!isRecord(oldValue ?? {}) || !isRecord(newValue ?? {})) {
    return [{ key: "value", before: oldValue, after: newValue, changed: !sameValue(oldValue, newValue) }];
  }

  const before = (oldValue ?? {}) as Record<string, AuditJson>;
  const after = (newValue ?? {}) as Record<string, AuditJson>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];

  return keys.map((key) => ({
    key,
    before: key in before ? before[key] : undefined,
    after: key in after ? after[key] : undefined,
    changed: !sameValue(before[key], after[key]),
  }));
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function formatAuditValue(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    return value.every((item) => typeof item !== "object" || item === null)
      ? value.map((item) => String(item)).join(", ")
      : JSON.stringify(value);
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function humanizeKey(key: string): string {
  const spaced = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** One-line summary of what changed, for the table. */
export function summarizeAuditLog(log: Pick<AuditLogItem, "oldValue" | "newValue">, maxItems = 2): string {
  const changes = auditChanges(log.oldValue, log.newValue);
  const changed = changes.filter((change) => change.changed);
  const rows = (changed.length > 0 ? changed : changes).slice(0, maxItems);
  if (rows.length === 0) return "—";

  const text = rows
    .map(({ key, before, after }) =>
      before === undefined || before === null
        ? `${humanizeKey(key)}: ${formatAuditValue(after)}`
        : after === undefined || after === null
          ? `${humanizeKey(key)}: ${formatAuditValue(before)} removed`
          : `${humanizeKey(key)}: ${formatAuditValue(before)} → ${formatAuditValue(after)}`
    )
    .join(" · ");
  const extra = (changed.length > 0 ? changed : changes).length - rows.length;
  return extra > 0 ? `${text} · +${extra} more` : text;
}
