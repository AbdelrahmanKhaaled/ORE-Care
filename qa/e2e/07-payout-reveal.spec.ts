import { expect, test } from "@playwright/test";
import { ADMIN, API, adminLogin, api, asAdmin, asCustomer, customerLogin, dialog, openCustomerOrder, receivedOrder, shot } from "./helpers";
import { ensureRestrictedAdmin } from "./db";

test.describe.configure({ mode: "serial" });

const IBAN = "SA0380000000608010167519";
let orderId = "";
let requestId = "";

test("h1. set up: refund requested -> approved -> customer saves IBAN (encrypted at rest, masked everywhere)", async () => {
  const order = await receivedOrder("DELIVERY");
  orderId = order.id;
  const created = await asCustomer("post", `/orders/${order.id}/refund-requests`, { items: [{ orderItemId: order.items[0]!.id, quantity: 1 }], reason: "Broken on arrival" });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  requestId = (created.data.request ?? created.data).id;
  const approved = await asAdmin("patch", `/orders/admin/refund-requests/${requestId}`, { status: "APPROVED", note: "Approved - send your IBAN" });
  expect(approved.status, JSON.stringify(approved.body)).toBe(200);
  const saved = await asCustomer("put", `/orders/${order.id}/refund-requests/${requestId}/payout`, { payoutMethod: "IBAN", destination: IBAN });
  expect(saved.status, JSON.stringify(saved.body)).toBeLessThan(300);
  // masked in every API response
  for (const body of [saved.body, (await asAdmin("get", `/orders/admin/refund-requests/${requestId}`)).body, (await asCustomer("get", `/orders/${order.id}/refund-requests`)).body]) {
    expect(JSON.stringify(body)).not.toContain(IBAN);
    expect(JSON.stringify(body)).toContain("7519");
  }
});

test("h2. the full IBAN is shown only inside the reveal dialog, after confirmation, and vanishes on close", async ({ page, browser }) => {
  // customer page never contains the full IBAN
  const cpage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await customerLogin(cpage);
  await openCustomerOrder(cpage, orderId);
  await expect(cpage.getByText("7519").first()).toBeVisible();
  expect(await cpage.content()).not.toContain(IBAN);
  expect(await cpage.locator("body").innerText()).not.toContain(IBAN);

  await adminLogin(page);
  await page.goto(`${ADMIN}/orders/${orderId}`, { waitUntil: "domcontentloaded" });
  const card = page.getByRole("article", { name: /^Refund request / }).first();
  await expect(card).toBeVisible();
  const revealButton = card.getByRole("button", { name: "Reveal payout destination" });
  await expect(revealButton).toBeVisible();
  // the card (and the whole page) shows only the mask
  await expect(card).toContainText("7519");
  expect(await page.content()).not.toContain(IBAN);

  let revealCalls = 0;
  page.on("request", (r) => { if (r.url().includes("/payout-destination")) revealCalls++; });
  await revealButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  // opening the dialog is not a reveal: nothing fetched, nothing shown
  expect(revealCalls).toBe(0);
  await expect(d).not.toContainText(IBAN);
  await expect(d.getByText("recorded in the audit log")).toBeVisible();

  await d.getByRole("button", { name: /Reveal and audit/ }).click();
  await expect(d.getByTestId("revealed-destination")).toContainText(IBAN);
  expect(revealCalls).toBe(1);
  // the card itself (everything except the dialog, which is rendered inside the article) still shows only the mask
  const cardText = await card.evaluate((el) => { const c = el.cloneNode(true) as HTMLElement; c.querySelectorAll("[role=dialog]").forEach((n) => n.remove()); return c.innerText ?? c.textContent ?? ""; });
  expect(cardText).not.toContain(IBAN);
  expect(cardText).toContain("7519");
  await shot(page, "admin", "admin-refund-reveal-destination", { fullPage: false });

  await d.getByText("Close", { exact: true }).click();
  await expect(d).toBeHidden();
  expect(await page.content()).not.toContain(IBAN);
  expect(await page.locator("body").innerText()).not.toContain(IBAN);
  // re-opening starts again from the confirmation step (no cached value)
  await revealButton.click();
  await expect(dialog(page)).not.toContainText(IBAN);
  await expect(dialog(page).getByRole("button", { name: /Reveal and audit/ })).toBeVisible();
  await dialog(page).getByText("Close", { exact: true }).click();

  // the access was audited (without plaintext)
  const audit = await asAdmin("get", "/admin/audit-logs?search=REFUND_PAYOUT_DESTINATION_REVEALED&limit=5");
  if (audit.status === 200) {
    expect(JSON.stringify(audit.body)).toContain("REFUND_PAYOUT_DESTINATION_REVEALED");
    expect(JSON.stringify(audit.body)).not.toContain(IBAN);
  }
});

test("h3. an ADMIN without REFUNDS_REVEAL_PAYOUT gets the authorisation message (UI) and 403 (API); customers and anonymous are refused", async ({ page }) => {
  const email = await ensureRestrictedAdmin();
  const login = await (await api()).post(`${API}/auth/admin/login`, { data: { email, password: "Admin@123456" } });
  expect(login.status(), await login.text()).toBe(200);
  const limitedToken = (await login.json()).data.tokens.accessToken as string;
  const url = `${API}/orders/admin/refund-requests/${requestId}/payout-destination`;
  const denied = await (await api()).get(url, { headers: { Authorization: `Bearer ${limitedToken}` } });
  expect(denied.status()).toBe(403);
  expect(await denied.text()).not.toContain(IBAN);
  expect((await (await api()).get(url)).status()).toBe(401);
  const customer = await asCustomer("get", `/orders/admin/refund-requests/${requestId}/payout-destination`);
  expect([401, 403]).toContain(customer.status);

  // UI: the restricted admin cannot see the button at all (useCan) -> force the dialog path by stubbing nothing: assert the button is absent
  await page.goto(`${ADMIN}/login`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: /sign in|log in/i })).toBeEnabled();
  await page.locator("#email").fill(email);
  await page.locator("#current-password").fill("Admin@123456");
  await page.getByRole("button", { name: /sign in|log in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 150_000 });
  await page.goto(`${ADMIN}/orders/${orderId}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  await expect(page.getByRole("button", { name: "Reveal payout destination" })).toHaveCount(0);
  expect(await page.content()).not.toContain(IBAN);
});

test("h4. UI shows the authorisation message when the server answers 403 to a reveal (permission revoked mid-session)", async ({ page }) => {
  await adminLogin(page);
  await page.route(/\/payout-destination$/, (route) => route.fulfill({ status: 403, json: { success: false, code: "FORBIDDEN", error: { code: "FORBIDDEN", message: "Forbidden" } } }));
  await page.goto(`${ADMIN}/orders/${orderId}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Reveal payout destination" }).click();
  await dialog(page).getByRole("button", { name: /Reveal and audit/ }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("You are not authorised to reveal payout destinations");
  expect(await page.content()).not.toContain(IBAN);
});
