import { describe, expect, it } from "vitest";
import { auditFiltersSchema } from "../schemas/audit-log.schema";
import {
  EMPTY_AUDIT_FILTERS,
  actionsForModule,
  auditActionTone,
  auditChanges,
  auditEntityRoute,
  formatAuditValue,
  hasActiveAuditFilters,
  summarizeAuditLog,
  toAuditQuery,
} from "./audit-log-format";

describe("toAuditQuery", () => {
  it("sends only set filters, with whole UTC days", () => {
    expect(
      toAuditQuery(
        { module: "ORDERS", action: "", actor: "", from: "2026-09-01", to: "2026-09-30" },
        "  cancel  "
      )
    ).toEqual({
      search: "cancel",
      module: "ORDERS",
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-30T23:59:59.999Z",
    });
  });

  it("returns an empty query without filters", () => {
    expect(toAuditQuery(EMPTY_AUDIT_FILTERS, "")).toEqual({});
    expect(hasActiveAuditFilters(EMPTY_AUDIT_FILTERS)).toBe(false);
    expect(hasActiveAuditFilters({ ...EMPTY_AUDIT_FILTERS, module: "USERS" })).toBe(true);
  });
});

describe("auditFiltersSchema", () => {
  it("rejects an inverted date range and a too-long search", () => {
    const inverted = auditFiltersSchema.safeParse({ ...EMPTY_AUDIT_FILTERS, from: "2026-09-30", to: "2026-09-01" });
    const long = auditFiltersSchema.safeParse({ ...EMPTY_AUDIT_FILTERS, search: "x".repeat(101) });

    expect(inverted.success).toBe(false);
    expect(long.success).toBe(false);
  });

  it("rejects a malformed actor id", () => {
    expect(auditFiltersSchema.safeParse({ ...EMPTY_AUDIT_FILTERS, actor: "1" }).success).toBe(false);
  });
});

describe("module and action helpers", () => {
  it("limits actions to the selected module", () => {
    expect(actionsForModule("BRANDS")).toEqual(["BRAND_CREATED", "BRAND_UPDATED", "BRAND_DELETED"]);
    expect(actionsForModule("")).toContain("ADMIN_PERMISSION_UPDATED");
  });

  it("classifies action tones", () => {
    expect(auditActionTone("BRAND_CREATED")).toBe("created");
    expect(auditActionTone("ORDER_CANCELLED")).toBe("removed");
    expect(auditActionTone("STOCK_ADJUSTMENT")).toBe("updated");
    expect(auditActionTone("ADMIN_LOGIN")).toBe("neutral");
  });

  it("links entities to the page and permission that guards it", () => {
    expect(auditEntityRoute({ entityType: "Order", entityId: "o1" })).toEqual({
      href: "/orders/o1",
      permission: "orders.view",
    });
    expect(auditEntityRoute({ entityType: "ProductReview", entityId: "r1" })).toBeNull();
    expect(auditEntityRoute({ entityType: "Product", entityId: null })).toBeNull();
  });
});

describe("auditChanges and summaries", () => {
  it("compares before and after snapshots field by field", () => {
    expect(auditChanges({ status: "PENDING", note: "x" }, { status: "CANCELLED", note: "x" })).toEqual([
      { key: "status", before: "PENDING", after: "CANCELLED", changed: true },
      { key: "note", before: "x", after: "x", changed: false },
    ]);
  });

  it("handles creations and deletions", () => {
    expect(auditChanges(null, { name: "Glow" })).toEqual([
      { key: "name", before: undefined, after: "Glow", changed: true },
    ]);
    expect(auditChanges(null, null)).toEqual([]);
  });

  it("summarizes changed fields first", () => {
    expect(
      summarizeAuditLog({ oldValue: { permissions: ["A"], role: "ADMIN" }, newValue: { permissions: ["A", "B"], role: "ADMIN" } })
    ).toBe("Permissions: A → A, B");
    expect(summarizeAuditLog({ oldValue: null, newValue: { name: "Glow", slug: "glow", isActive: true } })).toBe(
      "Name: Glow · Slug: glow · +1 more"
    );
  });

  it("formats values for display", () => {
    expect(formatAuditValue(null)).toBe("—");
    expect(formatAuditValue(true)).toBe("Yes");
    expect(formatAuditValue([])).toBe("None");
    expect(formatAuditValue({ a: 1 })).toBe('{"a":1}');
  });
});
