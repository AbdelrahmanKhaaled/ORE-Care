import { expect, test } from "@playwright/test";
import { adminLogin, adminOrder, dialog, openAdminOrder, placeOrder, sendErpApproval, shot, submitStatusDialog } from "./helpers";

test.describe.configure({ mode: "serial" });

test("a. delivery order lifecycle with the ERP approval gate", async ({ page }) => {
  const order = await placeOrder({ type: "DELIVERY" });
  await adminLogin(page);
  await openAdminOrder(page, order.id);
  const header = page.locator("main").first();
  await expect(header.getByText("Pending", { exact: true }).first()).toBeVisible();

  // PENDING -> CONFIRMED with a customer-facing note (UI)
  await page.getByRole("button", { name: "Confirm order" }).first().click();
  await expect(dialog(page).getByText("Note (visible to the customer)")).toBeVisible();
  await submitStatusDialog(page, "Confirm order", "Order confirmed - thank you for shopping with us");
  await expect(page.getByText("Pending Approval", { exact: true }).first()).toBeVisible();
  expect((await adminOrder(order.id)).status).toBe("CONFIRMED");

  // Start preparing before ERP approval -> popup (English only, dashboard locale) and the order stays CONFIRMED
  await page.getByRole("button", { name: "Start preparing" }).click();
  const popup = dialog(page);
  await expect(popup.getByText("Awaiting ERP Approval")).toBeVisible();
  await expect(popup.getByRole("button", { name: "OK" })).toBeVisible();
  await expect(popup.getByText(/has not yet been approved in INBUCO ERP/)).toBeVisible();
  // The dashboard is English-only: no Arabic copy is rendered next to it.
  await expect(popup.getByText("الطلب بانتظار موافقة نظام ERP")).toHaveCount(0);
  await expect(popup.getByRole("button", { name: "حسنًا" })).toHaveCount(0);
  await shot(page, "admin", "admin-order-erp-pending-popup", { fullPage: false });
  await popup.getByRole("button", { name: "OK" }).click();
  await expect(popup).toBeHidden();
  expect((await adminOrder(order.id)).status).toBe("CONFIRMED");
  expect((await adminOrder(order.id)).erpApproval.status).toBe("PENDING");
  await shot(page, "admin", "admin-order-erp-pending");

  // ERP approval arrives while the page is open: the badge flips through polling, the order is still Confirmed
  const hook = await sendErpApproval(order);
  expect(hook.status(), await hook.text()).toBeLessThan(300);
  await expect(page.getByText("Pending Approval", { exact: true })).toHaveCount(0, { timeout: 75_000 });
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/INV-/).first()).toBeVisible();
  const afterHook = await adminOrder(order.id);
  expect(afterHook.status).toBe("CONFIRMED");
  expect(afterHook.erpApproval.status).toBe("APPROVED");
  await shot(page, "admin", "admin-order-erp-approved");

  // Manual transitions, each with its own note
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(popup.getByText("Awaiting ERP Approval")).toHaveCount(0);
  await submitStatusDialog(page, "Start preparing", "We are packing your order");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("PREPARING");

  await page.getByRole("button", { name: "Out for delivery" }).click();
  await submitStatusDialog(page, "Mark out for delivery", "Courier is on the way");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("OUT_FOR_DELIVERY");

  await page.getByRole("button", { name: "Mark delivered" }).click();
  await submitStatusDialog(page, "Mark delivered", "Delivered to the front door");
  await expect.poll(async () => (await adminOrder(order.id)).status).toBe("DELIVERED");

  const final = await adminOrder(order.id);
  const notes = Object.fromEntries(final.statusHistory.map((h: { toStatus: string; note: string | null }) => [h.toStatus, h.note]));
  expect(notes).toMatchObject({
    CONFIRMED: "Order confirmed - thank you for shopping with us",
    PREPARING: "We are packing your order",
    OUT_FOR_DELIVERY: "Courier is on the way",
    DELIVERED: "Delivered to the front door",
  });
  // No duplicated shipment from the manual status changes (shipment creation is disabled in QA; none must exist)
  expect(final.shipment ?? null).toBeNull();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByText("Delivered to the front door")).toBeVisible();
  await shot(page, "admin", "admin-order-delivered-timeline");
});
