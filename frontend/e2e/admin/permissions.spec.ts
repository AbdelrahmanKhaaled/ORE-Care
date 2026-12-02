import { expect, test, type Page } from "@playwright/test";

import {
  ACCESS_DENIED,
  Api,
  RESTRICTED_ADMIN,
  SUPER_ADMIN,
  ensurePendingOrders,
  findAdminId,
  requireBackend,
  setAdminPermissions,
  settle,
  sidebarTitles,
  signIn,
  watchPage,
} from "./support";

interface Scenario {
  name: string;
  codes: string[];
  sidebar: string[];
  /** Page that must open, with the backend endpoint behind it. */
  allowed: { path: string; api: string };
  /** Pages that must show the access-denied state, with an endpoint that must return 403. */
  forbidden: Array<{ path: string; api: string }>;
  /** Extra UI checks on the allowed page (hidden actions etc.). */
  check?: (page: Page, ids: Record<string, string>) => Promise<void>;
}

const FORBIDDEN_POOL: Record<string, { path: string; api: string }> = {
  dashboard: { path: "/", api: "/admin/dashboard" },
  products: { path: "/products", api: "/admin/products" },
  orders: { path: "/orders", api: "/admin/orders" },
  users: { path: "/users", api: "/admin/users" },
  inventory: { path: "/inventory", api: "/admin/inventory" },
  reviews: { path: "/reviews", api: "/admin/reviews" },
  analytics: { path: "/analytics", api: "/admin/analytics" },
  audit: { path: "/audit-logs", api: "/admin/audit-logs" },
  // The brand list is a product-screen lookup; the brand detail still needs BRANDS_VIEW.
  brands: { path: "/brands", api: "/admin/brands/00000000-0000-7000-8000-000000000000" },
  // Branches are readable with ORDERS_VIEW or INVENTORY_VIEW.
  branches: { path: "/branches", api: "/admin/branches" },
  erp: { path: "/erp-sync", api: "/admin/erp/status" },
};

function forbiddenExcept(...keep: string[]) {
  return Object.entries(FORBIDDEN_POOL)
    .filter(([key]) => !keep.includes(key))
    .map(([, value]) => value);
}

const SCENARIOS: Scenario[] = [
  {
    name: "Users only (view)",
    codes: ["USERS_VIEW"],
    sidebar: ["Users"],
    allowed: { path: "/users", api: "/admin/users" },
    forbidden: forbiddenExcept("users"),
    check: async (page, ids) => {
      await page.goto(`/users/${ids.customer}`);
      await settle(page);
      await expect(page.getByRole("button", { name: /suspend|reactivate/i })).toHaveCount(0);
    },
  },
  {
    name: "Users (view + update)",
    codes: ["USERS_VIEW", "USERS_UPDATE"],
    sidebar: ["Users"],
    allowed: { path: "/users", api: "/admin/users" },
    forbidden: forbiddenExcept("users").slice(0, 3),
    check: async (page, ids) => {
      await page.goto(`/users/${ids.customer}`);
      await settle(page);
      await expect(page.getByRole("button", { name: /suspend|reactivate/i }).first()).toBeVisible();
    },
  },
  {
    name: "Products only (view)",
    codes: ["PRODUCTS_VIEW"],
    sidebar: ["Products"],
    allowed: { path: "/products", api: "/admin/products" },
    forbidden: [
      ...forbiddenExcept("products"),
      { path: "/categories", api: "/admin/categories/00000000-0000-7000-8000-000000000000" },
    ],
    check: async (page, ids) => {
      await expect(page.getByText("Managed by INBUCO").first()).toBeVisible();
      await expect(page.getByRole("link", { name: /create product/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /delete/i })).toHaveCount(0);
      await page.goto(`/products/${ids.product}`);
      await settle(page);
      await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
      await expect(page.getByText("Local details")).toBeVisible();
    },
  },
  {
    name: "Orders only (view)",
    codes: ["ORDERS_VIEW"],
    sidebar: ["Branches", "Orders"],
    allowed: { path: "/orders", api: "/admin/orders" },
    forbidden: forbiddenExcept("orders", "branches"),
    check: async (page, ids) => {
      await page.goto(`/orders/${ids.pendingOrder}`);
      await settle(page);
      await expect(page.getByRole("button", { name: /confirm order|cancel order/i })).toHaveCount(0);
    },
  },
  {
    name: "Inventory only (view)",
    codes: ["INVENTORY_VIEW"],
    sidebar: ["Inventory", "Branches"],
    allowed: { path: "/inventory", api: "/admin/inventory" },
    forbidden: forbiddenExcept("inventory", "branches"),
    check: async (page, ids) => {
      await expect(page.getByRole("columnheader", { name: "Reserved (local)" })).toBeVisible();
      await expect(page.getByRole("button", { name: /adjust/i })).toHaveCount(0);
      await page.goto(`/inventory/${ids.inventory}`);
      await settle(page);
      await expect(page.getByRole("region", { name: "Reservation history" })).toBeVisible();
      await expect(page.getByRole("button", { name: /adjust/i })).toHaveCount(0);
    },
  },
  {
    name: "Reviews only (view)",
    codes: ["REVIEWS_VIEW"],
    sidebar: ["Reviews"],
    allowed: { path: "/reviews", api: "/admin/reviews" },
    forbidden: forbiddenExcept("reviews"),
    check: async (page) => {
      await expect(page.getByRole("button", { name: /^(Hide|Publish) review by/ })).toHaveCount(0);
    },
  },
  {
    name: "ERP sync (view only)",
    codes: ["ERP_VIEW"],
    sidebar: ["ERP Sync"],
    allowed: { path: "/erp-sync", api: "/admin/erp/status" },
    forbidden: forbiddenExcept("erp"),
    check: async (page) => {
      await expect(page.getByRole("region", { name: "Recent synchronisation runs" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^(Full|Incremental|Stock-only) sync$/ })).toHaveCount(0);
    },
  },
  {
    name: "Analytics only",
    codes: ["ANALYTICS_VIEW"],
    sidebar: ["Analytics"],
    allowed: { path: "/analytics", api: "/admin/analytics" },
    forbidden: forbiddenExcept("analytics"),
  },
];

test.describe("Restricted ADMIN permissions (real API)", () => {
  requireBackend();
  test.describe.configure({ mode: "serial" });

  let superAdmin: Api;
  let adminId: string;
  const ids: Record<string, string> = {};

  test.beforeAll(async () => {
    superAdmin = await Api.admin(SUPER_ADMIN);
    adminId = await findAdminId(superAdmin, RESTRICTED_ADMIN.email);
    await ensurePendingOrders(superAdmin, 1);
    ids.customer = (await superAdmin.data("/admin/users?role=CUSTOMER&limit=1")).items[0].id;
    ids.pendingOrder = (await superAdmin.data("/admin/orders?status=PENDING&limit=1")).items[0].id;
    ids.inventory = (await superAdmin.data("/admin/inventory?limit=1")).items[0].productId;
    ids.product = (await superAdmin.data("/admin/products?limit=1")).items[0].id;
  });

  test.afterAll(async () => {
    if (superAdmin && adminId) await setAdminPermissions(superAdmin, adminId, []);
    await superAdmin?.dispose();
  });

  for (const scenario of SCENARIOS) {
    test(`${scenario.name}: sidebar, routes, actions and API agree`, async ({ page }) => {
      await setAdminPermissions(superAdmin, adminId, scenario.codes);

      const admin = await Api.admin(RESTRICTED_ADMIN);
      const me = await admin.data("/admin/me/permissions");
      expect(me.fullAccess).toBe(false);
      const granted = (me.permissions as Array<string | { code: string }>).map((p) => (typeof p === "string" ? p : p.code));
      expect(granted.sort()).toEqual([...scenario.codes].sort());

      expect((await admin.get(scenario.allowed.api)).status).toBe(200);
      for (const forbidden of scenario.forbidden) {
        expect((await admin.get(forbidden.api)).status, `GET ${forbidden.api}`).toBe(403);
      }
      await admin.dispose();

      const problems = watchPage(page);
      await signIn(page, RESTRICTED_ADMIN);
      await settle(page);
      expect(await sidebarTitles(page)).toEqual(scenario.sidebar);

      for (const forbidden of scenario.forbidden) {
        await page.goto(forbidden.path);
        await settle(page);
        await expect(page.getByText(ACCESS_DENIED), `direct URL ${forbidden.path}`).toBeVisible();
        await expect(page.getByRole("link", { name: `Go to ${scenario.sidebar[0]}` })).toBeVisible();
      }

      await page.goto(scenario.allowed.path);
      await settle(page);
      await expect(page.getByText(ACCESS_DENIED)).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await scenario.check?.(page, ids);

      expect(problems, "the UI must not call endpoints the admin cannot use").toEqual([]);
    });
  }

  test("an ADMIN with no permissions sees an explanation and no modules", async ({ page }) => {
    await setAdminPermissions(superAdmin, adminId, []);
    const problems = watchPage(page);
    await signIn(page, RESTRICTED_ADMIN);
    await settle(page);
    expect(await sidebarTitles(page)).toEqual([]);
    await expect(page.getByText(ACCESS_DENIED)).toBeVisible();
    await expect(page.getByText(/no dashboard permissions yet/i)).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("SUPER_ADMIN-only actions stay protected from a fully privileged ADMIN", async () => {
    const catalog = await superAdmin.data<Array<{ permissions: Array<{ code: string }> }>>("/admin/permissions");
    const everything = catalog.flatMap((group) => group.permissions.map((p) => p.code));
    await setAdminPermissions(superAdmin, adminId, everything);

    const admin = await Api.admin(RESTRICTED_ADMIN);
    const changeOwn = await admin.patch(`/admin/users/${adminId}/permissions`, { permissions: [] });
    const createAdmin = await admin.post("/admin/users/admins", {
      fullName: "Escalation Attempt",
      email: `escalation-${Date.now()}@orecare.com`,
      password: "Password@1234",
      phone: "+201099999999",
      permissions: everything,
    });
    expect(changeOwn.status).toBe(403);
    expect(createAdmin.status).toBe(403);

    const superAdminId = superAdmin.userId;
    const suspendSuper = await admin.patch(`/admin/users/${superAdminId}/status`, { status: "SUSPENDED" });
    expect([403, 409]).toContain(suspendSuper.status);
    const superAfter = await superAdmin.data(`/admin/users/${superAdminId}`);
    expect(superAfter.status).toBe("ACTIVE");
    await admin.dispose();
  });
});
