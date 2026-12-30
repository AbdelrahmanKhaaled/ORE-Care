import { createHmac, randomUUID } from "node:crypto";
import path from "node:path";
import { expect, type APIRequestContext, type Locator, type Page, request as pwRequest } from "@playwright/test";

export const API = "http://localhost:4002/api/v1";
export const API_ROOT = "http://localhost:4002";
export const ADMIN = "http://localhost:3102";
export const CUSTOMER = "http://localhost:3103";
/** `QA_SHOTS` keeps a run from replacing the screenshots in the documentation. */
export const SHOTS = process.env.QA_SHOTS ?? path.resolve(__dirname, "../../docs/screenshots");

export const ADMIN_CREDS = { email: "admin@qa.test", password: "Admin@123456" };
/** ADMIN with PRODUCTS_VIEW and PRODUCTS_UPDATE only. */
export const EDITOR_CREDS = { email: "editor@qa.test", password: "Admin@123456" };
export const SARAH = { phone: "+201000000011", password: "Customer@123456", local: "1000000011" };
export const AHMED = { phone: "+201000000012", password: "Customer@123456", local: "1000000012" };
const WEBHOOK = { key: "qa-notify-key", secret: "qa-webhook-secret", store: "qa-conn" };

export type Who = typeof SARAH | typeof AHMED;

let ctx: APIRequestContext | null = null;
export async function api(): Promise<APIRequestContext> {
  return (ctx ??= await pwRequest.newContext());
}

const tokenCache = new Map<string, { token: string; at: number }>();
async function token(kind: "admin" | "customer", who?: Who): Promise<string> {
  const key = kind === "admin" ? "admin" : who!.phone;
  const hit = tokenCache.get(key);
  if (hit && Date.now() - hit.at < 8 * 60_000) return hit.token;
  const res = await (await api()).post(`${API}/auth/${kind === "admin" ? "admin/login" : "login"}`, {
    data: kind === "admin" ? ADMIN_CREDS : { phone: who!.phone, password: who!.password },
  });
  expect(res.status(), await res.text()).toBe(200);
  const t = (await res.json()).data.tokens.accessToken as string;
  tokenCache.set(key, { token: t, at: Date.now() });
  return t;
}
export const adminToken = () => token("admin");
export const customerToken = (who: Who = SARAH) => token("customer", who);
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

type Method = "get" | "post" | "put" | "patch" | "delete";
export async function call(method: Method, url: string, t: string | null, data?: unknown, headers: Record<string, string> = {}) {
  const res = await (await api())[method](`${API}${url}`, { data, headers: { ...(t ? bearer(t) : {}), ...headers } });
  let body: any = null;
  try { body = await res.json(); } catch { /* empty */ }
  return { status: res.status(), body, data: body?.data, headers: res.headers() };
}
export const asAdmin = async (m: Method, url: string, data?: unknown) => call(m, url, await adminToken(), data);
export const asCustomer = async (m: Method, url: string, data?: unknown, who: Who = SARAH, headers: Record<string, string> = {}) =>
  call(m, url, await customerToken(who), data, headers);

export async function products() {
  const res = await call("get", "/catalog/products?limit=20", null);
  const items = res.data.items as { id: string; name: string }[];
  return { serum: items.find((p) => p.name === "Hydrating Serum")!.id, cleanser: items.find((p) => p.name === "Gentle Cleanser")!.id };
}

export async function branchIds() {
  const res = await asAdmin("get", "/orders/admin/pickup-branches");
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const list = (res.data.items ?? res.data) as { id: string; name?: string; nameEn?: string }[];
  const find = (needle: string) => list.find((b) => `${b.name} ${b.nameEn}`.includes(needle))!.id;
  return { olaya: find("Olaya"), malaz: find("Malaz") };
}

/** Real checkout through the API: clears the cart, adds 2 x Serum + 1 x Cleanser (or a custom basket) and POSTs /orders. */
export async function placeOrder(opts: { type?: "DELIVERY" | "PICKUP"; who?: Who; basket?: "full" | "single"; notes?: string } = {}) {
  const who = opts.who ?? SARAH;
  const t = await customerToken(who);
  const p = await products();
  await call("delete", "/cart/clear", t);
  const lines = opts.basket === "single" ? [[p.serum, 1]] : [[p.serum, 2], [p.cleanser, 1]];
  for (const [productId, quantity] of lines) {
    const add = await call("post", "/cart/items", t, { productId, quantity });
    expect(add.status, JSON.stringify(add.body)).toBeLessThan(300);
  }
  const body: Record<string, unknown> = { fulfillmentType: opts.type ?? "DELIVERY", ...(opts.notes ? { notes: opts.notes } : {}) };
  if (body.fulfillmentType === "DELIVERY") {
    const addresses = await call("get", "/users/addresses", t);
    body.addressId = (addresses.data as { id: string }[])[0]!.id;
  }
  const res = await call("post", "/orders", t, body, { "Idempotency-Key": randomUUID() });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.data as { id: string; orderNumber: string; items: { id: string; productName: string; quantity: number }[]; totalAmount: number };
}

export async function adminOrder(id: string) {
  const res = await asAdmin("get", `/admin/orders/${id}`);
  expect(res.status).toBe(200);
  return res.data;
}

export async function adminStatus(id: string, status: string, note?: string) {
  return asAdmin("patch", `/admin/orders/${id}/status`, { status, ...(note ? { note } : {}) });
}

let sentSeq = 0;
/** Signed INBUCO `order.confirmed` webhook (sentAt is unique per delivery so it is never treated as a duplicate body). */
export async function sendErpApproval(order: { id: string; orderNumber: string }, over: { event?: string; branchId?: string; sign?: boolean } = {}) {
  const event = over.event ?? "order.confirmed";
  const raw = JSON.stringify({
    event, storeId: WEBHOOK.store, sentAt: new Date(Date.now() + sentSeq++).toISOString(),
    data: [{ orderId: order.id, orderNumber: order.orderNumber, branchId: over.branchId ?? "inbuco-qa-1", invoice: { id: `i-${order.orderNumber}`, number: `INV-${order.orderNumber.slice(-6)}` } }],
  });
  const res = await (await api()).post(`${API_ROOT}/api/integrations/inbuco/notifications`, {
    data: raw,
    headers: {
      "content-type": "application/json", "x-webhook-event": event, "x-api-key": WEBHOOK.key,
      "x-signature": over.sign === false ? "0".repeat(64) : createHmac("sha256", WEBHOOK.secret).update(raw).digest("hex"),
    },
  });
  return res;
}

/**
 * INBUCO approves the invoice of a confirmed order. The approval itself moves the order to PREPARING, in one transaction
 * and exactly once; no administrator does it (docs/order-lifecycle/ORDER_STATE_MACHINE.md).
 */
export async function approveInErp(order: { id: string; orderNumber: string }) {
  const hook = await sendErpApproval(order);
  expect(hook.status(), await hook.text()).toBeLessThan(300);
  const after = await adminOrder(order.id);
  expect(after.status).toBe("PREPARING");
  expect(after.erpApproval.status).toBe("APPROVED");
  const steps = (after.statusHistory as { toStatus: string; note: string | null }[]).filter((h) => h.toStatus === "PREPARING");
  expect(steps, "one automatic step, without a note for the customer").toMatchObject([{ note: null }]);
}

/** Confirm -> (ERP approval) -> preparing -> ... through the real API, to reach a received order quickly. */
export async function completeViaApi(order: { id: string; orderNumber: string }, type: "DELIVERY" | "PICKUP") {
  if (type === "PICKUP") {
    const { olaya } = await branchIds();
    const r = await asAdmin("put", `/orders/${order.id}/pickup`, { branchId: olaya });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  const steps = type === "DELIVERY" ? ["CONFIRMED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] : ["CONFIRMED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"];
  for (const s of steps) {
    if (s === "PREPARING") {
      await approveInErp(order);
      continue;
    }
    const r = await adminStatus(order.id, s, `Note for ${s}`);
    expect(r.status, `${s}: ${JSON.stringify(r.body)}`).toBe(200);
  }
}

export async function receivedOrder(type: "DELIVERY" | "PICKUP", who: Who = SARAH) {
  const order = await placeOrder({ type, who });
  await completeViaApi(order, type);
  return order;
}

// ---------- UI helpers ----------
export async function adminLogin(page: Page, creds = ADMIN_CREDS) {
  await page.goto(`${ADMIN}/login`, { waitUntil: "domcontentloaded" });
  const submit = page.getByRole("button", { name: /sign in|log in/i });
  await expect(submit).toBeEnabled(); // enabled only once the form is hydrated
  await page.locator("#email").fill(creds.email);
  await page.locator("#current-password").fill(creds.password);
  await submit.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 150_000 });
}

export async function customerLogin(page: Page, who: Who = SARAH) {
  await page.goto(`${CUSTOMER}/login`, { waitUntil: "domcontentloaded" });
  const submit = page.getByRole("button", { name: /sign in|log in/i });
  await expect(submit).toBeEnabled();
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.getByLabel("Mobile number").fill(who.local);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await submit.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 150_000 });
}

export async function openAdminOrder(page: Page, id: string) {
  await page.goto(`${ADMIN}/orders/${id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: /ORE-|ORE/ }).first()).toBeVisible();
}
export const openCustomerOrder = async (page: Page, id: string) => page.goto(`${CUSTOMER}/orders/${id}`, { waitUntil: "domcontentloaded" });

export const dialog = (page: Page) => page.getByRole("dialog");

/** Fill the note of the open status dialog and submit it with its confirm button. */
export async function submitStatusDialog(page: Page, confirmLabel: string | RegExp, note?: string) {
  const d = dialog(page);
  await expect(d).toBeVisible();
  if (note) await d.getByLabel(/^Note \(visible to the customer\)|Cancellation reason/).fill(note);
  await d.getByRole("button", { name: confirmLabel }).click();
  await expect(d).toBeHidden();
}

const HIDE_DEV_UI = "nextjs-portal, [data-nextjs-toast], [data-nextjs-dev-tools-button] { display: none !important; }";

/**
 * Screenshot helper. Always hides the Next.js dev indicator ("N" / "Compiling"). Full-page captures are taken by growing the
 * viewport to the document height (no fixed/sticky stitching artefacts: sidebar, sticky header, bottom nav stay where they are).
 * Element captures hide fixed/sticky chrome that would overlap the element. `scrollTo` brings a locator into view for viewport shots.
 */
export async function shot(page: Page | Locator, app: "admin" | "customer", name: string, opts: { fullPage?: boolean; scrollTo?: Locator } = {}) {
  const file = path.join(SHOTS, app, `${name}.png`);
  const isPage = "goto" in page;
  const pg: Page = isPage ? (page as Page) : (page as Locator).page();
  await pg.addStyleTag({ content: HIDE_DEV_UI }).catch(() => undefined);
  await pg.evaluate(() => document.fonts?.ready).catch(() => undefined);
  if (opts.scrollTo) await opts.scrollTo.scrollIntoViewIfNeeded();
  if (isPage && (opts.fullPage ?? true)) {
    const original = pg.viewportSize();
    const mobile = (original?.width ?? 1440) < 600;
    if (mobile) {
      // phones: viewport capture only (a fixed bottom nav would overlap a stitched capture)
      await pg.screenshot({ path: file });
    } else {
      const height = await pg.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
      await pg.setViewportSize({ width: original?.width ?? 1440, height: Math.min(height, 6000) });
      await pg.waitForTimeout(500);
      await pg.screenshot({ path: file });
      if (original) await pg.setViewportSize(original);
    }
  } else if (isPage) {
    await pg.screenshot({ path: file });
  } else {
    const loc = page as Locator;
    const restore = await pg.evaluate((el) => {
      const hidden: { node: HTMLElement; value: string }[] = [];
      const target = el as Element | null;
      document.querySelectorAll<HTMLElement>("body *").forEach((node) => {
        const position = getComputedStyle(node).position;
        if ((position === "fixed" || position === "sticky") && !(target && node.contains(target)) && !(target && target.contains(node))) {
          hidden.push({ node, value: node.style.visibility });
          node.style.visibility = "hidden";
        }
      });
      (window as unknown as { __restore?: unknown }).__restore = hidden;
      return hidden.length;
    }, await loc.elementHandle()).catch(() => 0);
    await loc.screenshot({ path: file });
    if (restore) {
      await pg.evaluate(() => {
        const list = (window as unknown as { __restore?: { node: HTMLElement; value: string }[] }).__restore ?? [];
        list.forEach((h) => (h.node.style.visibility = h.value));
      });
    }
  }
  return file;
}

export const money = (n: number) => n.toFixed(2);
