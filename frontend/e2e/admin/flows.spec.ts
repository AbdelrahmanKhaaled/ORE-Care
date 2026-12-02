import { expect, test, type Page } from "@playwright/test";

import {
  Api,
  CUSTOMER_PHONES,
  RESTRICTED_ADMIN,
  SUPER_ADMIN,
  ensurePendingOrders,
  findAdminId,
  requireBackend,
  setAdminPermissions,
  settle,
  sidebar,
  sidebarTitles,
  signIn,
  watchPage,
} from "./support";

/**
 * End-to-end business flows against the real API. Every check after a mutation
 * navigates inside the app (sidebar links, no reload) so stale React Query
 * caches would be caught.
 */
async function navigate(page: Page, title: string) {
  await sidebar(page).getByRole("link", { name: title, exact: true }).click();
  await settle(page);
}

function dialog(page: Page) {
  return page.getByRole("dialog");
}

async function auditEntries(api: Api, query: string) {
  return (await api.data(`/admin/audit-logs?limit=100&${query}`)).items as Array<{
    action: string;
    entityId: string | null;
    actor: { id: string } | null;
    newValue: Record<string, unknown> | null;
    oldValue: Record<string, unknown> | null;
  }>;
}

test.describe("Admin business flows (real API)", () => {
  requireBackend();
  test.describe.configure({ mode: "serial" });

  let api: Api;

  test.beforeAll(async () => {
    api = await Api.admin(SUPER_ADMIN);
    await ensurePendingOrders(api, 3);
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  test("ERP catalog is read-only; product enrichment saves locally and is audited; the dashboard counts low-stock products", async ({ page }) => {
    const problems = watchPage(page);
    const lowStock = (await api.data("/admin/dashboard")).totals.lowStockProducts as number;
    const product = (await api.data("/admin/products?limit=1&status=ACTIVE")).items[0];
    const keyIngredient = `E2E ingredient ${Date.now().toString(36)}`;

    await signIn(page, SUPER_ADMIN);
    await settle(page);
    await expect(page.getByText(`${lowStock} to restock`).first()).toBeVisible();

    for (const title of ["Brands", "Categories", "Products"]) {
      await navigate(page, title);
      await expect(page.getByText("Managed by INBUCO").first()).toBeVisible();
      await expect(page.getByRole("link", { name: /^(create|add) /i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /delete/i })).toHaveCount(0);
    }

    await page.getByPlaceholder("Search by name, SKU or barcode").fill(product.sku ?? product.name);
    await settle(page);
    await page.getByRole("link", { name: `View ${product.name}` }).first().click();
    await page.waitForURL(new RegExp(`/products/${product.id}$`));
    await settle(page);
    await expect(page.getByText(product.erpExternalId).first()).toBeVisible();

    const form = page.getByRole("form", { name: "Local product details" });
    await form.getByLabel("Key ingredient").fill(keyIngredient);
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(async () => (await api.data(`/admin/products/${product.id}`)).keyIngredient).toBe(keyIngredient);
    const after = await api.data(`/admin/products/${product.id}`);
    expect(after.sku).toBe(product.sku);
    expect(after.regularPrice).toBe(product.regularPrice);

    const entry = (await auditEntries(api, "module=PRODUCTS&action=PRODUCT_UPDATED")).find((e) => e.entityId === product.id);
    expect(entry?.actor?.id).toBe(api.userId);
    expect(problems).toEqual([]);
  });

  test("pending order moves Confirmed → Preparing → Out for delivery → Delivered", async ({ page }) => {
    const problems = watchPage(page);
    const before = (await api.data("/admin/dashboard")).totals;
    const order = (await api.data("/admin/orders?status=PENDING&limit=1")).items[0];

    await signIn(page, SUPER_ADMIN);
    await navigate(page, "Orders");
    await page.getByPlaceholder("Search by order number, customer name or phone").fill(order.orderNumber);
    await settle(page);
    await page.getByText(order.orderNumber).first().click();
    await page.waitForURL(new RegExp(`/orders/${order.id}$`));
    await settle(page);

    const steps: Array<[string, string, string]> = [
      ["Confirm order", "Confirm order", "CONFIRMED"],
      ["Start preparing", "Start preparing", "PREPARING"],
      ["Out for delivery", "Mark out for delivery", "OUT_FOR_DELIVERY"],
      ["Mark delivered", "Mark delivered", "DELIVERED"],
    ];
    for (const [action, confirm, status] of steps) {
      await page.getByRole("button", { name: action, exact: true }).first().click();
      await dialog(page).getByRole("textbox").fill(`E2E ${status.toLowerCase()}`);
      await dialog(page).getByRole("button", { name: confirm, exact: true }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect.poll(async () => (await api.data(`/admin/orders/${order.id}`)).status).toBe(status);
    }
    await expect(page.getByRole("button", { name: /confirm order|start preparing|out for delivery|mark delivered|cancel order/i })).toHaveCount(0);

    await navigate(page, "Dashboard");
    const after = (await api.data("/admin/dashboard")).totals;
    expect(after.pendingOrders).toBe(before.pendingOrders - 1);
    expect(after.deliveredOrders).toBe(before.deliveredOrders + 1);
    await expect(page.getByText(`${after.pendingOrders} pending · ${after.deliveredOrders} delivered`)).toBeVisible();

    const entries = (await auditEntries(api, "module=ORDERS&action=ORDER_STATUS_UPDATED")).filter((e) => e.entityId === order.id);
    expect(entries.map((e) => e.newValue?.status).sort()).toEqual(["CONFIRMED", "DELIVERED", "OUT_FOR_DELIVERY", "PREPARING"]);
    expect(entries.every((e) => e.actor?.id === api.userId)).toBe(true);
    expect(problems).toEqual([]);
  });

  test("pending order can be cancelled with a reason that reaches the audit log", async ({ page }) => {
    const problems = watchPage(page);
    const order = (await api.data("/admin/orders?status=PENDING&limit=1")).items[0];
    const reason = `E2E cancellation ${Date.now()}`;

    await signIn(page, SUPER_ADMIN);
    await page.goto(`/orders/${order.id}`);
    await settle(page);
    await page.getByRole("button", { name: "Cancel order" }).first().click();
    await dialog(page).getByLabel("Cancellation reason").fill(reason);
    await dialog(page).getByRole("button", { name: "Cancel order", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await api.data(`/admin/orders/${order.id}`)).status).toBe("CANCELLED");
    await expect(page.getByText(reason).first()).toBeVisible();

    const entry = (await auditEntries(api, "module=ORDERS&action=ORDER_CANCELLED")).find((e) => e.entityId === order.id);
    expect(entry?.newValue).toMatchObject({ status: "CANCELLED", note: reason });
    expect(entry?.actor?.id).toBe(api.userId);
    expect(problems).toEqual([]);
  });

  test("inventory shows ERP, reserved and sellable stock with branch quantities and reservation history, without adjustment", async ({ page }) => {
    const problems = watchPage(page);
    const item = (await api.data("/admin/inventory?limit=1&lowStock=false")).items[0];
    expect(item.sellable).toBe(Math.max(0, item.erpAvailable - item.reservedQuantity));

    await signIn(page, SUPER_ADMIN);
    await navigate(page, "Inventory");
    await expect(page.getByRole("columnheader", { name: "ERP available" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Reserved (local)" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Sellable" })).toBeVisible();
    await expect(page.getByRole("button", { name: /adjust/i })).toHaveCount(0);

    await page.goto(`/inventory/${item.productId}`);
    await settle(page);
    await expect(page.getByText("Sellable units")).toBeVisible();
    await expect(page.getByText(String(item.sellable), { exact: true }).first()).toBeVisible();
    for (const branch of item.branches as Array<{ name: string }>) {
      await expect(page.getByRole("table", { name: "Stock per branch" }).getByText(branch.name)).toBeVisible();
    }
    await expect(page.getByRole("region", { name: "Reservation history" })).toBeVisible();
    expect((await api.patch(`/admin/inventory/${item.productId}/adjust`, { quantity: 1, movementType: "RESTOCK" })).status).toBe(404);
    expect(problems).toEqual([]);
  });

  test("ERP sync page shows the synchronisation status and recent runs", async ({ page }) => {
    const problems = watchPage(page);
    const status = await api.data("/admin/erp/status");

    await signIn(page, SUPER_ADMIN);
    await navigate(page, "ERP Sync");
    await expect(page.getByRole("heading", { level: 1, name: "ERP Sync" })).toBeVisible();
    await expect(page.getByText(`${status.counts.activeProducts.toLocaleString()} / ${status.counts.products.toLocaleString()}`)).toBeVisible();
    await expect(page.getByRole("region", { name: "Recent synchronisation runs" })).toBeVisible();
    for (const name of ["Full sync", "Incremental sync", "Stock-only sync"]) {
      await expect(page.getByRole("button", { name })).toBeVisible();
    }
    // Starting a run needs a reachable INBUCO, so the dialog is only opened and dismissed here.
    if (!status.isRunning) {
      await page.getByRole("button", { name: "Full sync" }).click();
      await expect(dialog(page)).toContainText("Start a full synchronisation?");
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test("hiding and republishing a review updates the product rating and the audit log", async ({ page }) => {
    const problems = watchPage(page);
    const reviews = (await api.data("/admin/reviews?status=PUBLISHED&limit=10")).items as Array<{
      id: string;
      reviewer: { fullName: string };
      product: { id: string };
    }>;
    const counts = new Map<string, number>();
    reviews.forEach((r) => counts.set(r.reviewer.fullName, (counts.get(r.reviewer.fullName) ?? 0) + 1));
    const review = reviews.find((r) => counts.get(r.reviewer.fullName) === 1) ?? reviews[0];
    const ratingBefore = (await api.data(`/admin/products/${review.product.id}`)).ratingCount as number;

    await signIn(page, SUPER_ADMIN);
    await navigate(page, "Reviews");
    await page.getByRole("button", { name: "Published", exact: true }).click().catch(() => undefined);
    await settle(page);
    await page.getByRole("button", { name: `Hide review by ${review.reviewer.fullName}` }).first().click();
    await dialog(page).getByRole("button", { name: "Hide review" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await api.data(`/admin/products/${review.product.id}`)).ratingCount).toBe(ratingBefore - 1);

    await page.getByRole("button", { name: /^Hidden/ }).first().click().catch(() => undefined);
    await settle(page);
    await page.getByRole("button", { name: `Publish review by ${review.reviewer.fullName}` }).first().click();
    await dialog(page).getByRole("button", { name: "Publish review" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await api.data(`/admin/products/${review.product.id}`)).ratingCount).toBe(ratingBefore);

    const entries = (await auditEntries(api, "module=REVIEWS&action=REVIEW_MODERATED")).filter((e) => e.entityId === review.id);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.every((e) => e.actor?.id === api.userId)).toBe(true);
    expect(problems).toEqual([]);
  });

  test("suspending a customer blocks their sign-in until reactivated", async ({ page }) => {
    const problems = watchPage(page, [/http 40[13]: POST .*\/auth\/login/]);
    const phone = CUSTOMER_PHONES[1];
    const customer = (await api.data(`/admin/users?role=CUSTOMER&search=${encodeURIComponent(phone.slice(3))}`)).items[0];
    expect(customer.status).toBe("ACTIVE");

    await signIn(page, SUPER_ADMIN);
    await page.goto(`/users/${customer.id}`);
    await settle(page);
    await page.getByRole("button", { name: "Suspend account" }).first().click();
    await dialog(page).getByRole("button", { name: "Suspend account" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await api.data(`/admin/users/${customer.id}`)).status).toBe("SUSPENDED");
    await expect(page.getByRole("button", { name: "Reactivate account" }).first()).toBeVisible();

    await expect(Api.customer(phone)).rejects.toThrow();

    await page.getByRole("button", { name: "Reactivate account" }).first().click();
    await dialog(page).getByRole("button", { name: "Reactivate account" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await api.data(`/admin/users/${customer.id}`)).status).toBe("ACTIVE");
    const again = await Api.customer(phone);
    await again.dispose();

    await navigate(page, "Users");
    await page.getByPlaceholder("Search by name, email or phone").fill(customer.fullName);
    await settle(page);
    await expect(page.getByRole("row", { name: new RegExp(customer.fullName) }).first()).toContainText(/active/i);

    const entries = (await auditEntries(api, "module=USERS&action=USER_STATUS_CHANGED")).filter((e) => e.entityId === customer.id);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.every((e) => e.actor?.id === api.userId)).toBe(true);
    expect(problems).toEqual([]);
  });

  test("permission changes apply to the admin's UI and are audited", async ({ page, browser }) => {
    const problems = watchPage(page);
    const adminId = await findAdminId(api, RESTRICTED_ADMIN.email);
    await setAdminPermissions(api, adminId, []);

    await signIn(page, SUPER_ADMIN);
    await page.goto(`/users/${adminId}`);
    await settle(page);
    await page.getByRole("switch", { name: "View Reviews" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await dialog(page).getByRole("button", { name: "Save permissions" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText("All changes saved")).toBeVisible();

    const me = await Api.admin(RESTRICTED_ADMIN);
    const permissions = (await me.data("/admin/me/permissions")).permissions as Array<string | { code: string }>;
    expect(permissions.map((p) => (typeof p === "string" ? p : p.code))).toEqual(["REVIEWS_VIEW"]);
    expect((await me.get("/admin/reviews")).status).toBe(200);
    await me.dispose();

    const context = await browser.newContext();
    const adminPage = await context.newPage();
    const adminProblems = watchPage(adminPage);
    await signIn(adminPage, RESTRICTED_ADMIN);
    await settle(adminPage);
    expect(await sidebarTitles(adminPage)).toEqual(["Reviews"]);

    await page.getByRole("switch", { name: "View Reviews" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await dialog(page).getByRole("button", { name: "Save permissions" }).click();
    await expect(page.getByText("All changes saved")).toBeVisible();

    await adminPage.reload();
    await settle(adminPage);
    expect(await sidebarTitles(adminPage)).toEqual([]);
    await context.close();

    const entries = (await auditEntries(api, "module=USERS&action=ADMIN_PERMISSION_UPDATED")).filter((e) => e.entityId === adminId);
    expect(entries.length).toBeGreaterThanOrEqual(2);
    expect(entries.every((e) => e.actor?.id === api.userId)).toBe(true);
    expect(problems).toEqual([]);
    expect(adminProblems).toEqual([]);
  });

  test("audit log page lists the flows above with filters and a detail drawer", async ({ page }) => {
    const problems = watchPage(page);
    await signIn(page, SUPER_ADMIN);
    await navigate(page, "Audit Logs");

    await page.getByLabel("Filter by module").selectOption("ORDERS");
    await settle(page);
    await page.getByLabel("Filter by action").selectOption("ORDER_CANCELLED");
    await settle(page);
    const rows = page.getByRole("table").getByRole("row");
    await expect(rows.nth(1)).toContainText("Order cancelled");

    await page.getByRole("button", { name: /^View details of/ }).first().click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("Performed by")).toBeVisible();
    await expect(drawer.getByText(/ORÈ CARE Super Administrator/).first()).toBeVisible();
    await expect(drawer.getByText(/E2E cancellation/).first()).toBeVisible();
    await expect(drawer.getByText(/password|passwordHash|refreshToken/i)).toHaveCount(0);
    expect(problems).toEqual([]);
  });
});
