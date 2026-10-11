import { expect, test } from "@playwright/test";

import { ACCESS_DENIED, Api, SUPER_ADMIN, requireBackend, settle, sidebarTitles, signIn, watchPage } from "./support";

const ALL_MODULES = [
  "Dashboard",
  "Analytics",
  "Products",
  "Categories",
  "Brands",
  "Inventory",
  "Orders",
  "Users",
  "Reviews",
  "Loyalty Points",
  "Coupons",
  "Audit Logs",
];

test.describe("Admin routes as SUPER_ADMIN (real API)", () => {
  requireBackend();

  let api: Api;
  const ids: Record<string, string> = {};

  test.beforeAll(async () => {
    api = await Api.admin(SUPER_ADMIN);
    ids.product = (await api.data("/admin/products?limit=1")).items[0].id;
    ids.category = (await api.data("/admin/categories?limit=1")).items[0].id;
    ids.brand = (await api.data("/admin/brands?limit=1")).items[0].id;
    ids.order = (await api.data("/admin/orders?limit=1")).items[0].id;
    ids.variant = (await api.data("/admin/inventory?limit=1")).items[0].variantId;
    ids.user = (await api.data("/admin/users?limit=1&role=CUSTOMER")).items[0].id;
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  test("guest direct URL access is redirected to sign in with a safe return path", async ({ page }) => {
    await page.goto("/orders");
    await expect(page).toHaveURL(/\/login\?next=%2Forders$/);
  });

  test("shows every module in the sidebar", async ({ page }) => {
    const problems = watchPage(page);
    await signIn(page, SUPER_ADMIN);
    await settle(page);
    expect(await sidebarTitles(page)).toEqual(ALL_MODULES);
    expect(problems).toEqual([]);
  });

  const routes: Array<{ path: (ids: Record<string, string>) => string; heading?: RegExp }> = [
    { path: () => "/", heading: /dashboard|welcome|overview/i },
    { path: () => "/products", heading: /^Products$/ },
    { path: () => "/products/create", heading: /add product|new product|create product/i },
    { path: (i) => `/products/${i.product}` },
    { path: () => "/categories", heading: /^Categories$/ },
    { path: () => "/categories/create", heading: /add category|new category|create category/i },
    { path: (i) => `/categories/${i.category}` },
    { path: () => "/brands", heading: /^Brands$/ },
    { path: () => "/brands/create", heading: /^Add brand$/ },
    { path: (i) => `/brands/${i.brand}`, heading: /^Edit / },
    { path: () => "/orders", heading: /^Orders$/ },
    { path: (i) => `/orders/${i.order}` },
    { path: () => "/inventory", heading: /^Inventory$/ },
    { path: (i) => `/inventory/${i.variant}` },
    { path: () => "/users", heading: /^Users$/ },
    { path: (i) => `/users/${i.user}` },
    { path: () => "/reviews", heading: /^Reviews$/ },
    { path: () => "/coupons", heading: /^Coupons$/ },
    { path: () => "/coupons/create", heading: /^Add coupon$/ },
    { path: () => "/analytics", heading: /analytics/i },
    { path: () => "/audit-logs", heading: /audit/i },
  ];

  for (const route of routes) {
    test(`opens ${route.path({ product: ":id", category: ":id", brand: ":id", order: ":id", variant: ":variantId", user: ":id" })} by direct URL with real data`, async ({ page }, testInfo) => {
      const problems = watchPage(page);
      await signIn(page, SUPER_ADMIN);
      const path = route.path(ids);
      await page.goto(path);
      await settle(page);

      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toBeVisible();
      if (route.heading) await expect(heading).toHaveText(route.heading);
      await expect(page.getByText(ACCESS_DENIED)).toHaveCount(0);
      await expect(page.getByText(/not found|couldn.t load|something went wrong/i)).toHaveCount(0);

      await page.screenshot({ path: testInfo.outputPath("page.png"), fullPage: true });
      expect(problems).toEqual([]);
    });
  }

  test("list pages show loading, error with retry, and empty states", async ({ page }) => {
    const ordersList = /\/api\/v1\/admin\/orders\?/;
    const problems = watchPage(page, [/http 503: GET .*\/admin\/orders\?/, /status of 503/]);
    await signIn(page, SUPER_ADMIN);

    await page.route(ordersList, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "Service unavailable", code: "SERVICE_UNAVAILABLE" }),
      });
    });
    await page.goto("/orders");
    await expect(page.getByRole("rowgroup", { name: "Loading rows" })).toBeVisible();
    const retry = page.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible({ timeout: 30_000 });

    await page.unroute(ordersList);
    await retry.click();
    await settle(page);
    await expect(retry).toHaveCount(0);
    await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();

    await page.getByPlaceholder("Search by order number, customer name or phone").fill("zz-no-such-order-zz");
    await settle(page);
    await expect(page.getByText("No matching orders")).toBeVisible();
    expect(problems).toEqual([]);
  });

  test("unknown detail IDs show a not-found state instead of crashing", async ({ page }) => {
    const missing = "00000000-0000-7000-8000-000000000000";
    const problems = watchPage(page, [/http 404: GET .*\/admin\/(orders|users|products|brands|categories)\//, /Failed to load resource.*404/]);
    await signIn(page, SUPER_ADMIN);
    for (const path of [`/orders/${missing}`, `/users/${missing}`]) {
      await page.goto(path);
      await settle(page);
      await expect(page.getByText(/not found|doesn.t point to|no longer exists|could ?n.t find|could not find/i).first()).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
});
