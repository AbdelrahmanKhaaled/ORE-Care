/* eslint-disable @typescript-eslint/no-explicit-any -- E2E specs read raw API payloads and assert their shape at runtime */
import { expect, request, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Real-backend E2E helpers. These specs run against a live API + seeded
 * database (see `backend/prisma/seed.ts`) and skip when the API is down.
 */
export const API_URL = process.env.E2E_API_URL ?? "http://localhost:4000/api/v1";

const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin@123456";

export const SUPER_ADMIN = { email: process.env.E2E_SUPER_ADMIN_EMAIL ?? "admin@orecare.com", password: ADMIN_PASSWORD };
/** Seeded ADMIN whose permissions the specs rewrite; never use it for anything else. */
export const RESTRICTED_ADMIN = { email: process.env.E2E_RESTRICTED_ADMIN_EMAIL ?? "sarah.admin@orecare.com", password: ADMIN_PASSWORD };
export const CUSTOMER_PHONES = ["+201000000011", "+201000000012"] as const;
/** Password of every seeded customer (`backend/prisma/seeds/users.seed.ts`). */
export const CUSTOMER_PASSWORD = process.env.E2E_CUSTOMER_PASSWORD ?? "Customer@123456";

export interface ApiResult<T = any> {
  status: number;
  body: { success: boolean; data: T; message?: string; code?: string };
}

export class Api {
  private constructor(
    private readonly context: APIRequestContext,
    readonly token: string,
    readonly userId: string
  ) {}

  static async admin(user: { email: string; password: string }): Promise<Api> {
    const context = await request.newContext();
    const res = await context.post(`${API_URL}/auth/admin/login`, { data: user });
    expect(res.status(), `admin login for ${user.email}`).toBe(200);
    const body = await res.json();
    return new Api(context, body.data.tokens.accessToken, body.data.user.id);
  }

  static async customer(phone: string): Promise<Api> {
    const context = await request.newContext();
    const res = await context.post(`${API_URL}/auth/login`, { data: { phone, password: CUSTOMER_PASSWORD } });
    expect(res.status(), `customer login for ${phone}`).toBe(200);
    const body = await res.json();
    return new Api(context, body.data.tokens.accessToken, body.data.user.id);
  }

  private async send<T>(method: "get" | "post" | "patch" | "delete", path: string, data?: unknown): Promise<ApiResult<T>> {
    const res = await this.context[method](`${API_URL}${path}`, {
      headers: { Authorization: `Bearer ${this.token}` },
      ...(data === undefined ? {} : { data }),
    });
    const text = await res.text();
    return { status: res.status(), body: text ? JSON.parse(text) : {} };
  }

  get<T = any>(path: string) {
    return this.send<T>("get", path);
  }
  post<T = any>(path: string, data?: unknown) {
    return this.send<T>("post", path, data);
  }
  patch<T = any>(path: string, data?: unknown) {
    return this.send<T>("patch", path, data);
  }
  delete<T = any>(path: string) {
    return this.send<T>("delete", path);
  }

  async data<T = any>(path: string): Promise<T> {
    const res = await this.get<T>(path);
    expect(res.status, `GET ${path}`).toBe(200);
    return res.body.data;
  }

  async dispose() {
    await this.context.dispose();
  }
}

export async function backendAvailable(): Promise<boolean> {
  try {
    const context = await request.newContext();
    const res = await context.get(`${API_URL}/health`, { timeout: 3000 });
    await context.dispose();
    return res.ok();
  } catch {
    return false;
  }
}

/** Call at the top of a describe block: skips the block when the real API is not running. */
export function requireBackend() {
  test.beforeAll(async () => {
    test.skip(!(await backendAvailable()), `ORÈ CARE API not reachable at ${API_URL}`);
  });
}

/** Replaces the restricted admin's permissions (SUPER_ADMIN only on the API). */
export async function setAdminPermissions(superAdmin: Api, adminId: string, codes: string[]) {
  const res = await superAdmin.patch(`/admin/users/${adminId}/permissions`, { permissions: codes });
  expect(res.status, `set permissions ${codes.join(",")}`).toBe(200);
}

export async function findAdminId(superAdmin: Api, email: string): Promise<string> {
  const users = await superAdmin.data<{ items: Array<{ id: string; email: string | null }> }>(
    `/admin/users?role=ADMIN&limit=100&search=${encodeURIComponent(email)}`
  );
  const user = users.items.find((item) => item.email === email);
  expect(user, `admin ${email} exists`).toBeTruthy();
  return user!.id;
}

/**
 * The order flows consume PENDING orders on every run; top them up through the
 * real customer checkout (saved address + cart + order) so the suite stays repeatable.
 */
export async function ensurePendingOrders(superAdmin: Api, minimum: number, phone: string = CUSTOMER_PHONES[1]) {
  const pending = async () => (await superAdmin.data("/admin/orders?status=PENDING&limit=1")).pagination.total as number;
  let missing = minimum - (await pending());
  if (missing <= 0) return;

  const customer = await Api.customer(phone);
  try {
    const addresses = (await customer.data("/users/addresses")) as Array<{ id: string; isDefault: boolean }>;
    const address = addresses.find((a) => a.isDefault) ?? addresses[0];
    expect(address, `customer ${phone} needs a saved address to place orders`).toBeTruthy();

    const stock = (await superAdmin.data("/admin/inventory?limit=100")).items as Array<{
      variantId: string;
      isActive: boolean;
      quantityOnHand: number;
      product: { status: string };
    }>;
    const variant = stock.find((v) => v.isActive && v.product.status === "ACTIVE" && v.quantityOnHand >= 10);
    expect(variant, "an active variant with stock to order").toBeTruthy();

    for (; missing > 0; missing--) {
      expect((await customer.post("/cart/items", { variantId: variant!.variantId, quantity: 1 })).status).toBeLessThan(300);
      const order = await customer.post("/orders", { addressId: address!.id, notes: "E2E pending order" });
      expect(order.status, `place order: ${order.body.message ?? ""}`).toBeLessThan(300);
    }
  } finally {
    await customer.dispose();
  }
}

/** Seeded demo images live on a third-party CDN that may be unreachable from the test machine. */
const EXTERNAL_ASSETS = [/https:\/\/images\.unsplash\.com\//];

/**
 * Collects console errors, uncaught page errors, failed requests and HTTP >= 400
 * responses. Tests assert the list is empty so any unexpected failure is reported.
 */
export function watchPage(page: Page, allow: RegExp[] = []) {
  const problems: string[] = [];
  const patterns = [...allow, ...EXTERNAL_ASSETS];
  const allowed = (text: string) => patterns.some((pattern) => pattern.test(text));

  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = `console: ${message.text()} @ ${message.location().url}`;
    if (!allowed(text)) problems.push(text);
  });
  page.on("pageerror", (error) => {
    const text = `pageerror: ${error.message}`;
    if (!allowed(text)) problems.push(text);
  });
  page.on("requestfailed", (req) => {
    const reason = req.failure()?.errorText ?? "";
    // Navigations and React Query cancellations abort in-flight requests on purpose.
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(reason)) return;
    const text = `requestfailed: ${req.method()} ${req.url()} ${reason}`;
    if (!allowed(text)) problems.push(text);
  });
  page.on("response", (res) => {
    if (res.status() < 400) return;
    const text = `http ${res.status()}: ${res.request().method()} ${res.url()}`;
    if (!allowed(text)) problems.push(text);
  });

  return problems;
}

export async function signIn(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.locator("#current-password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await expect(page.getByText("Opening dashboard")).toHaveCount(0, { timeout: 15_000 });
}

/** Waits until the shell, permission gate and the page's own queries have settled. */
export async function settle(page: Page) {
  await expect(page.getByText("Opening dashboard")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByText("Checking your access")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}

export function sidebar(page: Page) {
  return page.locator('[data-sidebar="sidebar"]').first();
}

export async function sidebarTitles(page: Page): Promise<string[]> {
  const nav = sidebar(page);
  await expect(nav.locator('[aria-busy="true"]')).toHaveCount(0);
  return nav
    .locator('[data-sidebar="content"] [data-sidebar="menu-button"]')
    .evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? "").trim()).filter(Boolean));
}

export const ACCESS_DENIED = "You don't have access to this page";

export function uniqueName(prefix: string) {
  return `${prefix} ${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}
