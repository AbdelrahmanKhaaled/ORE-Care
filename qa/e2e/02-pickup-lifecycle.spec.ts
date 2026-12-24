import { expect, test } from "@playwright/test";
import { adminLogin, adminOrder, asAdmin, branchIds, customerLogin, dialog, openAdminOrder, openCustomerOrder, placeOrder, sendErpApproval, shot, submitStatusDialog } from "./helpers";

test.describe.configure({ mode: "serial" });

test("b1. pickup order lifecycle (branch assigned in the UI) and branch details for the customer", async ({ page, browser }) => {
  const order = await placeOrder({ type: "PICKUP" });
  await adminLogin(page);
  await openAdminOrder(page, order.id);

  // Assign the Olaya branch through the fulfilment configuration form
  const config = page.getByRole("heading", { name: "Pickup branch" }).locator("..");
  await expect(config.getByText("Select the collection branch before confirming.")).toBeVisible();
  const select = config.getByLabel("Collection branch");
  await expect(select.locator("option", { hasText: "Olaya Branch" })).toHaveCount(1, { timeout: 60_000 });
  await select.selectOption({ label: (await select.locator("option", { hasText: "Olaya Branch" }).textContent())!.trim() });
  await config.getByRole("button", { name: "Save pickup information" }).click();
  await expect(config.getByText("Pickup information saved.")).toBeVisible();
  await expect.poll(async () => (await adminOrder(order.id)).pickup?.branchName).toContain("Olaya");
  await expect(config.getByText(/Collection code:/)).toBeVisible();
  await shot(page, "admin", "admin-pickup-branch-assigned");

  await page.getByRole("button", { name: "Confirm order" }).first().click();
  await submitStatusDialog(page, "Confirm order", "Your order is confirmed for collection");
  await expect(page.getByText("Pending Approval", { exact: true }).first()).toBeVisible();

  // Gate (pickup too)
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(dialog(page).getByText("Awaiting ERP Approval")).toBeVisible();
  await dialog(page).getByRole("button", { name: "OK" }).click();
  expect((await adminOrder(order.id)).status).toBe("CONFIRMED");

  expect((await sendErpApproval(order)).status()).toBeLessThan(300);
  await expect(page.getByText("Pending Approval", { exact: true })).toHaveCount(0, { timeout: 75_000 });
  expect((await adminOrder(order.id)).status).toBe("CONFIRMED");

  await page.getByRole("button", { name: "Start preparing" }).click();
  await submitStatusDialog(page, "Start preparing", "We are preparing your items");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("PREPARING");
  await page.getByRole("button", { name: "Ready for pickup" }).click();
  await submitStatusDialog(page, "Mark ready", "Ready at the cashier desk");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("READY_FOR_PICKUP");
  await page.getByRole("button", { name: "Mark collected" }).first().click();
  await submitStatusDialog(page, "Mark collected", "Collected by the customer");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("PICKED_UP");
  await shot(page, "admin", "admin-pickup-order-picked-up");

  // Customer view: branch name + address + phone
  const cpage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await customerLogin(cpage);
  await openCustomerOrder(cpage, order.id);
  const panel = cpage.getByRole("heading", { name: "Pickup information" }).locator("..");
  await expect(panel.getByText("Olaya Branch")).toBeVisible();
  await expect(panel.getByTestId("pickup-branch-address")).toContainText("12 Olaya Street");
  await expect(panel.getByText(/Branch phone:/)).toContainText("011");
  await expect(panel.getByText(/Collection code:/)).toBeVisible();
  await expect(cpage.getByText("Collected by the customer")).toBeVisible();
  await shot(panel, "customer", "customer-pickup-branch-address");
  await shot(cpage, "customer", "customer-pickup-order-picked-up");
});

test("b2. a pickup branch without an address shows the fallback text and invents nothing", async ({ page }) => {
  const order = await placeOrder({ type: "PICKUP", basket: "single" });
  const { malaz } = await branchIds();
  expect((await asAdmin("put", `/orders/${order.id}/pickup`, { branchId: malaz })).status).toBe(200);
  await customerLogin(page);
  await openCustomerOrder(page, order.id);
  const panel = page.getByRole("heading", { name: "Pickup information" }).locator("..");
  await expect(panel.getByText("Malaz Branch (no address)")).toBeVisible();
  await expect(panel.getByTestId("pickup-branch-address")).toHaveText("Branch address not available");
  await expect(panel.getByText(/Olaya|Riyadh|Street/)).toHaveCount(0);
  await expect(panel.getByText(/Branch phone:/)).toHaveCount(0);
  await expect(panel.getByText(/undefined|null/)).toHaveCount(0);
  await shot(panel, "customer", "customer-pickup-no-address");
});
