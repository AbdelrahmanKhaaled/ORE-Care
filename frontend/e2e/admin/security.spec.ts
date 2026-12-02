import { expect, request, test } from "@playwright/test";

import { API_URL, Api, CUSTOMER_PHONES, SUPER_ADMIN, ensurePendingOrders, requireBackend, signIn, watchPage } from "./support";

const SENSITIVE_KEYS = /"(password|passwordHash|refreshToken|refreshTokenHash|tokenHash|otp|otpCode|otpHash|secret)"\s*:/i;

test.describe("Security against the real API", () => {
  requireBackend();

  let superAdmin: Api;
  let customerA: Api;
  let customerB: Api;

  test.beforeAll(async () => {
    superAdmin = await Api.admin(SUPER_ADMIN);
    await ensurePendingOrders(superAdmin, 1);
    customerA = await Api.customer(CUSTOMER_PHONES[0]);
    customerB = await Api.customer(CUSTOMER_PHONES[1]);
  });

  test.afterAll(async () => {
    await Promise.all([superAdmin?.dispose(), customerA?.dispose(), customerB?.dispose()]);
  });

  test("a customer cannot sign in to the admin dashboard or call admin endpoints", async ({ page }) => {
    const context = await request.newContext();
    const login = await context.post(`${API_URL}/auth/admin/login`, {
      data: { email: "nouf.harbi@example.com", password: "Customer@123456" },
    });
    expect(login.status()).toBe(401);
    await context.dispose();

    for (const path of [
      "/admin/dashboard",
      "/admin/products",
      "/admin/orders",
      "/admin/users",
      "/admin/audit-logs",
      "/admin/me/permissions",
      "/orders/admin/all",
    ]) {
      expect((await customerA.get(path)).status, path).toBe(403);
    }
    const order = (await superAdmin.data("/admin/orders?status=PENDING&limit=1")).items[0];
    expect((await customerA.patch(`/admin/orders/${order.id}/status`, { status: "CANCELLED" })).status).toBe(403);
    expect((await customerA.patch(`/orders/${order.id}/confirm`)).status).toBe(403);

    const problems = watchPage(page, [/http 401: POST .*\/api\/auth\/login/, /status of 401/]);
    await page.goto("/login");
    await page.getByLabel("Email").fill("nouf.harbi@example.com");
    await page.locator("#current-password").fill("Customer@123456");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/orders");
    await expect(page).toHaveURL(/\/login\?next=%2Forders$/);
    expect(problems).toEqual([]);
  });

  test("a customer cannot read or cancel another customer's order", async () => {
    const theirOrders = (await superAdmin.data(`/admin/orders?limit=100&status=PENDING`)).items as Array<{
      id: string;
      customerPhone: string | null;
    }>;
    const foreign = theirOrders.find((o) => o.customerPhone && o.customerPhone !== CUSTOMER_PHONES[0]);
    expect(foreign, "a pending order owned by someone else").toBeTruthy();
    const ownList = (await customerA.data("/orders?limit=100")).items as Array<{ id: string }>;
    expect(ownList.some((o) => o.id === foreign!.id)).toBe(false);

    expect([403, 404]).toContain((await customerA.get(`/orders/${foreign!.id}`)).status);
    expect([403, 404]).toContain((await customerA.delete(`/orders/${foreign!.id}`)).status);
    expect((await superAdmin.data(`/admin/orders/${foreign!.id}`)).status).toBe("PENDING");
  });

  test("a customer cannot change another customer's addresses or reviews", async () => {
    const addresses = (await customerB.data("/users/addresses")) as Array<{ id: string }> | { items: Array<{ id: string }> };
    const list = Array.isArray(addresses) ? addresses : addresses.items;
    test.skip(list.length === 0, "customer B has no saved address");
    const target = list[0].id;

    expect([403, 404]).toContain((await customerA.patch(`/users/addresses/${target}`, { street: "Hijacked" })).status);
    expect([403, 404]).toContain((await customerA.delete(`/users/addresses/${target}`)).status);

    const reviewsOfB = (await customerB.data("/reviews/me?limit=5")) as { items: Array<{ id: string }> };
    if (reviewsOfB.items.length > 0) {
      expect([403, 404]).toContain((await customerA.delete(`/reviews/${reviewsOfB.items[0].id}`)).status);
    }
  });

  test("the audit actor always comes from the token, never from the request body", async () => {
    const product = (await superAdmin.data("/admin/products?limit=1")).items[0] as { id: string; isFeatured: boolean };
    // The enrichment body is strict: actor fields (and ERP fields) are rejected outright.
    const spoofed = await superAdmin.patch(`/admin/products/${product.id}`, {
      isFeatured: product.isFeatured,
      adminId: "00000000-0000-7000-8000-000000000001",
      actorId: customerA.userId,
      userId: customerA.userId,
    });
    expect(spoofed.status).toBe(422);
    expect((await superAdmin.patch(`/admin/products/${product.id}`, { sku: "HIJACK" })).status).toBe(422);

    const updated = await superAdmin.patch(`/admin/products/${product.id}`, { isFeatured: product.isFeatured });
    expect(updated.status).toBe(200);
    const entries = (await superAdmin.data(`/admin/audit-logs?module=PRODUCTS&action=PRODUCT_UPDATED&limit=100`)).items as Array<{
      entityId: string;
      actor: { id: string } | null;
    }>;
    const entry = entries.find((e) => e.entityId === product.id);
    expect(entry?.actor?.id).toBe(superAdmin.userId);
  });

  test("API responses never expose passwords, hashes or tokens", async () => {
    const adminRow = (await superAdmin.data("/admin/users?role=ADMIN&limit=1")).items[0];
    const customerRow = (await superAdmin.data("/admin/users?role=CUSTOMER&limit=1")).items[0];
    for (const path of [
      "/admin/users?limit=50",
      `/admin/users/${adminRow.id}`,
      `/admin/users/${customerRow.id}`,
      `/admin/users/${adminRow.id}/permissions`,
      "/admin/audit-logs?limit=100",
      "/admin/audit-logs?module=AUTH&limit=100",
      "/admin/me/permissions",
      "/users/me",
    ]) {
      const res = await superAdmin.get(path);
      expect(res.status, path).toBe(200);
      expect(JSON.stringify(res.body), path).not.toMatch(SENSITIVE_KEYS);
      expect(JSON.stringify(res.body), path).not.toMatch(/scrypt:/);
    }
  });

  test("the browser never stores the access or refresh token in readable storage", async ({ page, context }) => {
    await signIn(page, SUPER_ADMIN);
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(storage).not.toMatch(/eyJ[a-zA-Z0-9_-]{10,}\./);
    const cookies = await context.cookies();
    const readable = cookies.filter((cookie) => !cookie.httpOnly && /eyJ/.test(cookie.value));
    expect(readable).toEqual([]);
    const refresh = cookies.find((cookie) => /refresh/i.test(cookie.name));
    expect(refresh?.httpOnly).toBe(true);
    expect(refresh?.sameSite).not.toBe("None");
  });
});
