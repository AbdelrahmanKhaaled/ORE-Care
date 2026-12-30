import { expect, test } from "@playwright/test";
import { AHMED, adminOrder, adminStatus, asAdmin, asCustomer, call, customerLogin, openCustomerOrder, placeOrder, receivedOrder, sendErpApproval, shot } from "./helpers";

test.describe.configure({ mode: "serial" });

test("f1. a customer token cannot use any admin refund endpoint; anonymous calls are 401", async () => {
  const order = await receivedOrder("DELIVERY");
  const created = await asCustomer("post", `/orders/${order.id}/refund-requests`, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken on arrival" });
  expect(created.status).toBe(201);
  const id = created.data.id as string;
  const base = "/orders/admin/refund-requests";
  for (const [m, url, body] of [
    ["get", base, undefined], ["get", `${base}/${id}`, undefined],
    ["patch", `${base}/${id}`, { status: "APPROVED" }], ["post", `${base}/${id}/process`, {}],
    ["post", `${base}/${id}/result`, { outcome: "REFUNDED", payoutReference: "X", confirmPayoutCompleted: true }],
  ] as const) {
    const res = await asCustomer(m, url, body);
    expect(res.status, `${m} ${url}`).toBe(403);
    const anon = await call(m, url, null, body);
    expect(anon.status, `anon ${m} ${url}`).toBe(401);
  }
  // nothing changed
  expect((await asAdmin("get", `${base}/${id}`)).data.status).toBe("REQUESTED");
  // customer cannot drive order statuses either
  expect((await asCustomer("patch", `/admin/orders/${order.id}/status`, { status: "CANCELLED" })).status).toBe(403);
});

test("f2. customer B cannot see or touch customer A's refund requests", async () => {
  const order = await receivedOrder("DELIVERY");
  const created = await asCustomer("post", `/orders/${order.id}/refund-requests`, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken on arrival" });
  expect(created.status).toBe(201);
  const id = created.data.id as string;
  expect((await asCustomer("get", `/orders/${order.id}/refund-requests`, undefined, AHMED)).status).toBe(404);
  expect((await asCustomer("post", `/orders/${order.id}/refund-requests`, { items: [{ orderItemId: order.items[1]!.id, quantity: 1 }], reason: "Not my order" }, AHMED)).status).toBe(404);
  expect((await asCustomer("put", `/orders/${order.id}/refund-requests/${id}/payout`, { payoutMethod: "IBAN", destination: "SA0380000000608010167519" }, AHMED)).status).toBe(404);
  expect((await asCustomer("get", `/orders/${order.id}`, undefined, AHMED)).status).toBe(404);
  // A's request is untouched
  expect((await asAdmin("get", `/orders/admin/refund-requests/${id}`)).data.payoutMask ?? null).toBeNull();
});

test("f3. double-clicking Submit creates exactly one request; a stale form gets the friendly 409", async ({ page }) => {
  const order = await receivedOrder("DELIVERY");
  await customerLogin(page);
  await openCustomerOrder(page, order.id);
  await page.getByRole("button", { name: "Request a refund" }).click();
  const form = page.getByRole("form", { name: "Request a refund" });
  await form.getByRole("checkbox", { name: /Gentle Cleanser/ }).check();
  await form.getByLabel("Tell us what happened").fill("Pump does not work at all");
  await form.getByRole("button", { name: "Submit refund request" }).dblclick();
  await expect(page.getByText("Refund request submitted")).toBeVisible();
  const list = await asCustomer("get", `/orders/${order.id}/refund-requests`);
  expect(list.data.requests).toHaveLength(1);
  expect(list.data.requests[0].requestedAmount).toBe(100);

  // stale form: the page offers the Serum; meanwhile another request (API) claims both serum units
  // (realtime pushes would refresh the form on their own, so the list endpoint is pinned to its stale snapshot)
  const second = await placeOrderForStale(page);
  await expect(second.page.getByRole("form", { name: "Request a refund" })).toBeVisible();
  const snapshot = (await asCustomer("get", `/orders/${second.order.id}/refund-requests`)).body;
  await page.route(new RegExp(`/orders/${second.order.id}/refund-requests$`), (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: snapshot }) : route.continue());
  const taken = await asCustomer("post", `/orders/${second.order.id}/refund-requests`, { items: [{ orderItemId: second.order.items.find((i) => i.productName === "Hydrating Serum")!.id, quantity: 2 }], reason: "Claimed elsewhere" });
  expect(taken.status).toBe(201);
  const f = second.page.getByRole("form", { name: "Request a refund" });
  await f.getByRole("checkbox", { name: /Hydrating Serum/ }).check();
  await f.getByLabel("Tell us what happened").fill("Duplicate attempt for the same units");
  await f.getByRole("button", { name: "Submit refund request" }).click();
  await expect(f.getByRole("alert").filter({ hasText: /more than is still available|already part of a refund request/ })).toBeVisible();
  expect((await asCustomer("get", `/orders/${second.order.id}/refund-requests`)).data.requests).toHaveLength(1);
  await shot(second.page, "customer", "customer-refund-states-duplicate-409");
});

async function placeOrderForStale(page: import("@playwright/test").Page) {
  const order = await receivedOrder("DELIVERY");
  await openCustomerOrder(page, order.id);
  await page.getByRole("button", { name: "Request a refund" }).click();
  return { order, page };
}

test("f4. the ERP approval gate cannot be bypassed through either status endpoint", async () => {
  const order = await placeOrder({ type: "DELIVERY", basket: "single" });
  expect((await adminStatus(order.id, "CONFIRMED")).status).toBe(200);
  for (const url of [`/orders/${order.id}/status`, `/admin/orders/${order.id}/status`]) {
    const res = await asAdmin("patch", url, { status: "PREPARING", note: "sneaky" });
    expect(res.status, url).toBe(409);
    expect(res.body.error.details.reason).toBe("ERP_ORDER_APPROVAL_REQUIRED");
  }
  expect((await adminOrder(order.id)).status).toBe("CONFIRMED");

  // forged / unsigned webhooks do not approve
  const bad = await sendErpApproval(order, { sign: false });
  expect(bad.status()).toBeGreaterThanOrEqual(400);
  expect((await adminOrder(order.id)).erpApproval.status).toBe("PENDING");
  // a different event does not approve
  await sendErpApproval(order, { event: "order.updated" });
  expect((await adminOrder(order.id)).erpApproval.status).toBe("PENDING");
  // a webhook for an unknown order id is ignored and approves nothing here
  await sendErpApproval({ id: "00000000-0000-7000-8000-000000000000", orderNumber: "ORE-UNKNOWN" });
  expect((await adminOrder(order.id)).erpApproval.status).toBe("PENDING");

  // the real signal approves and moves the order on exactly once; repeating it changes nothing
  expect((await sendErpApproval(order)).status()).toBeLessThan(300);
  expect((await sendErpApproval(order)).status()).toBeLessThan(300);
  const after = await adminOrder(order.id);
  expect(after.status).toBe("PREPARING");
  expect(after.erpApproval.status).toBe("APPROVED");
  expect(after.statusHistory.filter((h: { toStatus: string }) => h.toStatus === "PREPARING")).toHaveLength(1);
  expect((await asAdmin("patch", `/admin/orders/${order.id}/status`, { status: "PREPARING" })).status).toBe(409);
});
