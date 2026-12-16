import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_CODES, hasPermission, type EffectivePermissions } from "./permissions";
import { requiredPermission } from "./route-permissions";

const admin = (...codes: string[]): EffectivePermissions => ({ fullAccess: false, codes: new Set(codes) });

describe("hasPermission", () => {
  it("grants SUPER_ADMIN every permission, even before anything loads", () => {
    for (const permission of PERMISSIONS) {
      expect(hasPermission("SUPER_ADMIN", null, permission)).toBe(true);
    }
  });

  it("grants an ADMIN exactly the mapped backend codes", () => {
    const perms = admin("PRODUCTS_VIEW", "ORDERS_UPDATE_STATUS", "ERP_VIEW");

    expect(hasPermission("ADMIN", perms, "products.view")).toBe(true);
    expect(hasPermission("ADMIN", perms, "orders.update")).toBe(true);
    expect(hasPermission("ADMIN", perms, "orders.cancel")).toBe(true);
    expect(hasPermission("ADMIN", perms, "erp.view")).toBe(true);
    expect(hasPermission("ADMIN", perms, "erp.sync")).toBe(false);
    expect(hasPermission("ADMIN", perms, "products.update")).toBe(false);
    expect(hasPermission("ADMIN", perms, "orders.view")).toBe(false);
  });

  it("denies an ADMIN while permissions are unknown", () => {
    expect(hasPermission("ADMIN", null, "dashboard.view")).toBe(false);
  });

  it("never grants SUPER_ADMIN-only permissions to an ADMIN, whatever the payload says", () => {
    expect(hasPermission("ADMIN", { fullAccess: true, codes: new Set<string>(Object.values(PERMISSION_CODES).flat().filter((code) => code !== null)) }, "users.manage_admins")).toBe(false);
  });

  it("lets SETTINGS_UPDATE open the shipping settings it edits", () => {
    expect(hasPermission("ADMIN", admin("SETTINGS_UPDATE"), "settings.view")).toBe(true);
    expect(hasPermission("ADMIN", admin("SETTINGS_VIEW"), "settings.update")).toBe(false);
  });

  it("grants branches.view with either INVENTORY_VIEW or ORDERS_VIEW", () => {
    expect(hasPermission("ADMIN", admin("INVENTORY_VIEW"), "branches.view")).toBe(true);
    expect(hasPermission("ADMIN", admin("ORDERS_VIEW"), "branches.view")).toBe(true);
    expect(hasPermission("ADMIN", admin("PRODUCTS_VIEW"), "branches.view")).toBe(false);
  });

  it.each(["CUSTOMER", undefined, null, "OWNER"])("denies role %s", (role) => {
    expect(hasPermission(role, admin("PRODUCTS_VIEW"), "products.view")).toBe(false);
  });
});

describe("requiredPermission", () => {
  it.each([
    ["/", "dashboard.view"],
    ["/analytics", "analytics.view"],
    ["/products", "products.view"],
    ["/products/0190a000-0000-7000-8000-000000000001", "products.view"],
    ["/categories", "categories.view"],
    ["/brands", "brands.view"],
    ["/branches", "branches.view"],
    ["/erp-sync", "erp.view"],
    ["/inventory/0190a000-0000-7000-8000-000000000001", "inventory.view"],
    ["/orders/order-1", "orders.view"],
    ["/users/user-1", "users.view"],
    ["/reviews", "reviews.view"],
    ["/audit-logs", "audit.view"],
    ["/loyalty", "loyalty.view"],
    ["/loyalty/0190a000-0000-7000-8000-000000000001", "loyalty.view"],
    ["/coupons", "coupons.view"],
    ["/coupons/create", "coupons.create"],
    ["/coupons/0190a000-0000-7000-8000-000000000001", "coupons.view"],
    ["/coupons/0190a000-0000-7000-8000-000000000001/edit", "coupons.update"],
    ["/settings/shipping", "settings.view"],
  ])("%s requires %s", (path, permission) => {
    expect(requiredPermission(path)).toBe(permission);
  });

  it("does not match look-alike paths", () => {
    expect(requiredPermission("/productsx")).toBeNull();
    expect(requiredPermission("/settings")).toBeNull();
  });
});
