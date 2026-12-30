import { devices, expect, test, type Page } from "@playwright/test";
import { ADMIN, adminLogin, asAdmin, asCustomer, customerLogin, dialog, openCustomerOrder, receivedOrder, shot } from "./helpers";

test.describe.configure({ mode: "serial" });

const IBAN = "SA0380000000608010167519";
const TAG = Date.now().toString(36);

const openAdminOrderPage = async (page: Page, id: string) => {
  await page.goto(`${ADMIN}/orders/${id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Refund requests" })).toBeVisible();
};
const adminCard = (page: Page) => page.getByRole("article", { name: /^Refund request / }).first();
const customerCard = (page: Page) => page.getByRole("article", { name: /^Refund request,/ }).first();

async function customerRequestRefund(page: Page, orderId: string, pick: { name: string; extraUnits?: number }[], reason: string) {
  await openCustomerOrder(page, orderId);
  await page.getByRole("button", { name: "Request a refund" }).click();
  const form = page.getByRole("form", { name: "Request a refund" });
  await expect(form).toBeVisible();
  for (const item of pick) {
    await form.getByRole("checkbox", { name: new RegExp(item.name) }).check();
    for (let i = 0; i < (item.extraUnits ?? 0); i++) await form.getByRole("button", { name: `Increase quantity of ${item.name}` }).click();
  }
  await form.getByLabel("Tell us what happened").fill(reason);
  return form;
}

async function adminDialogSubmit(page: Page, submit: string | RegExp) {
  const d = dialog(page);
  await d.getByRole("button", { name: submit }).click();
  await expect(d).toBeHidden();
}

test("e1. full refund on a delivered order: request, approve, payout details, failed, retry, refunded", async ({ page, browser }) => {
  const order = await receivedOrder("DELIVERY");
  const adminPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await adminLogin(adminPage);
  await customerLogin(page);

  // --- customer requests a full refund
  const form = await customerRequestRefund(page, order.id, [{ name: "Hydrating Serum", extraUnits: 1 }, { name: "Gentle Cleanser" }], `Both items arrived damaged ${TAG}`);
  await expect(page.getByTestId("refund-estimate")).toContainText("Estimated refund: 200 SAR");
  await shot(page.getByRole("form", { name: "Request a refund" }), "customer", "customer-refund-form");
  await form.getByRole("button", { name: "Submit refund request" }).click();
  await expect(page.getByText("Refund request submitted")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(customerCard(page)).toContainText("Under review");
  await expect(customerCard(page)).toContainText("Full refund");
  await shot(page, "customer", "customer-refund-states-under-review");

  // --- admin approves with a customer-facing note
  await openAdminOrderPage(adminPage, order.id);
  const card = adminCard(adminPage);
  await expect(card).toContainText("Requested");
  await expect(card).toContainText("Full refund");
  await expect(card.getByRole("button", { name: "Approve" })).toBeVisible();
  await shot(adminPage.locator("article").first(), "admin", "admin-refund-request-card");
  await card.getByRole("button", { name: "Approve" }).click();
  const d = dialog(adminPage);
  await expect(d.getByText(/does not.* send any money/i)).toBeVisible();
  await d.getByLabel("Note (visible to the customer)").fill(`Approved - please send your IBAN ${TAG}`);
  await shot(adminPage, "admin", "admin-refund-approve-dialog", { fullPage: false });
  await adminDialogSubmit(adminPage, "Approve request");
  await expect(adminCard(adminPage)).toContainText("Approved (not paid yet)");
  // --- returned goods are inspected before any payout (docs/order-lifecycle/AFTER_SALES_API.md)
  await expect(adminCard(adminPage)).toContainText("Record the return inspection before the payout");
  await expect(adminCard(adminPage).getByRole("button", { name: "Start payout" })).toHaveCount(0);
  const requestId = (await asAdmin("get", `/orders/admin/refund-requests?orderId=${order.id}`)).data.items[0].id as string;
  expect((await asAdmin("post", `/orders/admin/refund-requests/${requestId}/process`, {})).status).toBe(409);
  await adminCard(adminPage).getByRole("button", { name: "Record return inspection" }).click();
  for (const outcome of await dialog(adminPage).getByLabel("Outcome").all()) await outcome.selectOption("DAMAGED");
  await adminDialogSubmit(adminPage, "Save inspection");
  await expect(adminCard(adminPage).getByRole("list", { name: "Inspection", exact: true }).getByText(/^Received \d+\/\d+ × .*: DAMAGED$/)).toHaveCount(2);
  await expect(adminCard(adminPage).getByRole("button", { name: "Start payout" })).toBeDisabled(); // awaiting payout details
  await expect(adminCard(adminPage)).toContainText("has not provided payout details");
  await shot(adminPage.locator("article").first(), "admin", "admin-refund-start-payout-disabled");

  // --- customer sees "approved, not sent" + note, adds IBAN (only masked afterwards)
  await openCustomerOrder(page, order.id);
  await expect(customerCard(page)).toContainText("Approved - refund not sent yet");
  await expect(customerCard(page)).toContainText(`Approved - please send your IBAN ${TAG}`);
  await expect(customerCard(page)).not.toContainText("Refund sent");
  const payout = page.getByRole("form", { name: "Refund payout details" });
  await expect(payout).toBeVisible();
  await shot(page, "customer", "customer-refund-list-approved");
  await payout.getByLabel("IBAN", { exact: true }).fill(IBAN);
  await payout.getByRole("button", { name: "Save payout details" }).click();
  await expect(customerCard(page)).toContainText("7519");
  await expect(payout).toBeHidden();
  const html = await page.content();
  expect(html).not.toContain(IBAN);
  expect(html).not.toContain("SA03800000006080");
  expect(await page.locator("input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join("|"))).not.toContain("SA03");
  await shot(page, "customer", "customer-refund-states-payout-saved");
  const apiView = await asCustomer("get", `/orders/${order.id}/refund-requests`);
  expect(JSON.stringify(apiView.body)).not.toContain(IBAN);

  // --- admin starts payout, FAILED, retry, REFUNDED
  await openAdminOrderPage(adminPage, order.id);
  await expect(adminCard(adminPage)).toContainText("7519");
  await expect(adminCard(adminPage)).not.toContainText(IBAN);
  await expect(adminCard(adminPage).getByRole("button", { name: "Start payout" })).toBeEnabled();
  await adminCard(adminPage).getByRole("button", { name: "Start payout" }).click();
  await shot(adminPage, "admin", "admin-refund-process-dialog", { fullPage: false });
  await adminDialogSubmit(adminPage, "Start payout");
  await expect(adminCard(adminPage)).toContainText("Processing payout");
  await expect(adminCard(adminPage).getByRole("button", { name: "Start payout" })).toHaveCount(0);

  await adminCard(adminPage).getByRole("button", { name: "Record result" }).click();
  await dialog(adminPage).getByLabel("Result").selectOption("FAILED");
  await dialog(adminPage).getByLabel(/Error description/).fill(`Bank rejected the transfer INTERNAL-${TAG}`);
  await adminDialogSubmit(adminPage, "Save result");
  await expect(adminCard(adminPage)).toContainText("Payout failed");
  await expect(adminCard(adminPage)).toContainText(`INTERNAL-${TAG}`); // admin sees the error

  await openCustomerOrder(page, order.id);
  await expect(customerCard(page)).toContainText("Delayed - we will retry");
  expect(await page.content()).not.toContain(`INTERNAL-${TAG}`);
  expect(JSON.stringify((await asCustomer("get", `/orders/${order.id}/refund-requests`)).body)).not.toContain("INTERNAL-");
  await shot(page, "customer", "customer-refund-states-delayed");

  await expect(adminCard(adminPage).getByRole("button", { name: "Retry payout" })).toBeEnabled();
  await adminCard(adminPage).getByRole("button", { name: "Retry payout" }).click();
  await adminDialogSubmit(adminPage, "Start payout");
  await expect(adminCard(adminPage)).toContainText("Processing payout");
  await expect(adminCard(adminPage)).toContainText("Payout attempts");

  await adminCard(adminPage).getByRole("button", { name: "Record result" }).click();
  const rd = dialog(adminPage);
  await expect(rd.getByLabel("Payout reference")).toBeVisible();
  await rd.getByRole("button", { name: "Save result" }).click(); // nothing filled in
  await expect(rd).toBeVisible();
  await expect(rd.getByText(/reference/i).last()).toBeVisible();
  await rd.getByLabel("Payout reference").fill(`TRX-${TAG}`);
  await rd.getByRole("button", { name: "Save result" }).click(); // reference but no confirmation checkbox
  await expect(rd).toBeVisible();
  await expect(rd.getByRole("alert").filter({ hasText: /confirm/i })).toBeVisible();
  expect((await asAdmin("get", `/orders/admin/refund-requests?orderId=${order.id}`)).data.items[0].status).toBe("PROCESSING");
  await shot(adminPage, "admin", "admin-refund-result-dialog", { fullPage: false });
  await rd.getByRole("checkbox").check();
  await adminDialogSubmit(adminPage, "Save result");
  await expect(adminCard(adminPage)).toContainText("Money returned");
  await expect(adminCard(adminPage)).toContainText(`TRX-${TAG}`);
  await expect(adminCard(adminPage).getByRole("button", { name: /Start payout|Retry payout|Record result|Approve/ })).toHaveCount(0);
  const done = (await asAdmin("get", `/orders/admin/refund-requests?orderId=${order.id}`)).data.items[0];
  expect(done.status).toBe("REFUNDED");
  expect(done.moneyReturned).toBe(true);
  expect(done.payoutReference).toBe(`TRX-${TAG}`);
  expect(done.processedBy).toBeTruthy();
  await shot(adminPage.locator("article").first(), "admin", "admin-refund-request-card-refunded");

  await openCustomerOrder(page, order.id);
  await expect(customerCard(page)).toContainText("Refund sent");
  await expect(page.getByRole("button", { name: "Request a refund" })).toHaveCount(0); // nothing left to refund
  await shot(page, "customer", "customer-refund-states-refunded");
});

test("e2. partial refund on a picked-up pickup order, lowered approval, and a rejection with a required note", async ({ page, browser }) => {
  const order = await receivedOrder("PICKUP");
  const adminPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await adminLogin(adminPage);
  await customerLogin(page);

  // select 1 of the 2 serum units
  const form = await customerRequestRefund(page, order.id, [{ name: "Hydrating Serum" }], `Wrong shade ${TAG}`);
  await expect(page.getByTestId("qty-" + (order.items.find((i) => i.productName === "Hydrating Serum")!.id))).toHaveText("1");
  await expect(page.getByTestId("refund-estimate")).toContainText("Estimated refund: 50 SAR");
  await form.getByRole("button", { name: "Submit refund request" }).click();
  await expect(page.getByText("Refund request submitted")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(customerCard(page)).toContainText("Partial refund");

  await openAdminOrderPage(adminPage, order.id);
  await expect(adminCard(adminPage)).toContainText("Partial refund");
  await adminCard(adminPage).getByRole("button", { name: "Approve" }).click();
  // cannot raise above the requested amount
  const d = dialog(adminPage);
  await d.getByLabel("Approved amount (optional)").fill("80");
  await d.getByRole("button", { name: "Approve request" }).click();
  await expect(adminPage.getByText(/can't be higher than the amount the customer requested/).first()).toBeVisible();
  await expect(d).toBeVisible(); // not applied
  await expect(d.getByRole("alert")).toContainText(/can't be higher than the amount the customer requested/); // also shown inside the dialog (the toast sits under the overlay)
  await shot(adminPage, "admin", "admin-refund-approve-above-requested-error", { fullPage: false });
  const raised = (await asAdmin("get", `/orders/admin/refund-requests?orderId=${order.id}`)).data.items[0];
  expect(raised.status).toBe("REQUESTED");
  // the API itself answers 409 with the reason
  const direct = await asAdmin("patch", `/orders/admin/refund-requests/${raised.id}`, { status: "APPROVED", approvedAmount: 80 });
  expect(direct.status).toBe(409);
  expect(direct.body.error.details.reason).toBe("REFUND_APPROVED_ABOVE_REQUESTED");
  // lowering is fine
  await d.getByLabel("Approved amount (optional)").fill("30");
  await d.getByRole("button", { name: "Approve request" }).click();
  await expect(d).toBeHidden();
  await expect(adminCard(adminPage)).toContainText("30 SAR");
  const approved = (await asAdmin("get", `/orders/admin/refund-requests/${raised.id}`)).data;
  expect(approved.approvedAmount).toBe(30);
  expect(approved.requestedAmount).toBe(50);

  // second request (remaining units) is rejected; the note is mandatory
  const second = await asCustomer("post", `/orders/${order.id}/refund-requests`, { items: [{ orderItemId: order.items.find((i) => i.productName === "Gentle Cleanser")!.id, quantity: 1 }], reason: `Changed my mind ${TAG}` });
  expect(second.status, JSON.stringify(second.body)).toBe(201);
  await adminPage.reload({ waitUntil: "domcontentloaded" });
  const pending = adminPage.getByRole("article", { name: /^Refund request / }).filter({ hasText: "Requested" }).first();
  await pending.getByRole("button", { name: "Reject" }).click();
  const rd = dialog(adminPage);
  await rd.getByRole("button", { name: "Reject request" }).click();
  await expect(rd).toBeVisible();
  await expect(rd.getByRole("alert")).toBeVisible(); // note required
  await rd.getByLabel(/^Note \(visible to the customer\)/).fill(`Outside our policy ${TAG}`);
  await adminDialogSubmit(adminPage, "Reject request");
  await expect(adminPage.getByRole("article", { name: /^Refund request / }).filter({ hasText: "Rejected" })).toHaveCount(1);

  await openCustomerOrder(page, order.id);
  const declined = page.getByRole("article", { name: /^Refund request, Declined/ });
  await expect(declined).toContainText(`Outside our policy ${TAG}`);
  await expect(page.getByRole("article", { name: /^Refund request, Approved/ })).toBeVisible();
  await shot(page, "customer", "customer-refund-states-declined-and-approved");

  // customer mobile viewport
  const mobile = await browser.newContext({ ...devices["Pixel 7"] });
  const mp = await mobile.newPage();
  await customerLogin(mp);
  await openCustomerOrder(mp, order.id);
  await expect(mp.getByRole("heading", { name: "Refunds" })).toBeVisible();
  expect(await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await mp.getByRole("heading", { name: "Refunds" }).scrollIntoViewIfNeeded();
  await shot(mp.getByRole("heading", { name: "Refunds" }).locator(".."), "customer", "customer-refund-list-mobile");
  await mobile.close();

  // admin list page
  await adminPage.goto(`${ADMIN}/orders/refunds`, { waitUntil: "domcontentloaded" });
  await expect(adminPage.getByRole("heading", { name: "After-sales requests" })).toBeVisible();
  await expect(adminPage.getByRole("article", { name: /^Refund request / }).first()).toBeVisible();
  await adminPage.getByLabel("Status").selectOption("REJECTED");
  await expect(adminPage.getByRole("article", { name: /^Refund request / }).first()).toContainText("Rejected");
  await shot(adminPage, "admin", "admin-refund-list", { fullPage: false });
});
