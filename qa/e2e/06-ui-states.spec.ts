import { expect, test } from "@playwright/test";
import { ADMIN, adminLogin, customerLogin, openCustomerOrder, receivedOrder, shot } from "./helpers";

test.describe.configure({ mode: "serial" });

test("g1. customer refund section: loading, error + retry, empty (nothing requested yet)", async ({ page }) => {
  const order = await receivedOrder("DELIVERY");
  await customerLogin(page);
  const pattern = new RegExp(`/orders/${order.id}/refund-requests$`);

  // loading: the list answers slowly -> skeleton, then the section
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(pattern, async (route) => { await gate; await route.continue(); });
  await openCustomerOrder(page, order.id);
  await expect(page.getByText("Order progress").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Request a refund" })).toHaveCount(0);
  await expect(page.locator("div.animate-shimmer.h-24")).toBeVisible();
  await shot(page, "customer", "customer-refund-states-loading", { fullPage: false });
  release();
  await expect(page.getByRole("button", { name: "Request a refund" })).toBeVisible();
  await page.unroute(pattern);

  // empty: eligible, no request yet -> only the call to action, no empty list or "undefined"
  const section = page.getByRole("heading", { name: "Refunds" }).locator("..");
  await expect(section.getByRole("article")).toHaveCount(0);
  await expect(section.getByRole("list")).toHaveCount(0);
  await shot(section, "customer", "customer-refund-states-empty");

  // error: the list endpoint fails -> message + Try again; the retry recovers
  let fail = true;
  await page.route(pattern, (route) => (fail ? route.fulfill({ status: 500, json: { success: false, code: "INTERNAL", error: { code: "INTERNAL", message: "boom" } } }) : route.continue()));
  await openCustomerOrder(page, order.id);
  await expect(page.getByText("We couldn't load your refund requests.")).toBeVisible();
  await shot(page.getByRole("heading", { name: "Refunds" }).locator(".."), "customer", "customer-refund-states-error");
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Request a refund" })).toBeVisible();

  // form validation + disabled submit while pending
  await page.getByRole("button", { name: "Request a refund" }).click();
  const form = page.getByRole("form", { name: "Request a refund" });
  await form.getByRole("button", { name: "Submit refund request" }).click();
  await expect(form.getByText("Select at least one item.")).toBeVisible();
  await expect(form.getByText(/Please tell us why/)).toBeVisible();
  await shot(form, "customer", "customer-refund-form-validation");
  await form.getByRole("checkbox", { name: /Gentle Cleanser/ }).check();
  await form.getByLabel("Tell us what happened").fill("The bottle leaked in the bag");
  await page.route(/refund-requests$/, async (route) => {
    if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await form.getByRole("button", { name: "Submit refund request" }).click();
  await expect(form.getByLabel("Tell us what happened")).toBeDisabled();
  await expect(form.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await shot(form, "customer", "customer-refund-form-submitting");
  await expect(page.getByText("Refund request submitted")).toBeVisible();
  await shot(page.getByRole("heading", { name: "Refunds" }).locator(".."), "customer", "customer-refund-states-submitted");
});

test("g2. admin refund screens: loading, error + retry, empty, filtered empty", async ({ page }) => {
  const order = await receivedOrder("DELIVERY");
  await adminLogin(page);
  const list = /\/orders\/admin\/refund-requests\?/;

  // order page: empty
  await page.goto(`${ADMIN}/orders/${order.id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("No refund requests for this order.")).toBeVisible();
  await shot(page.locator("div").filter({ has: page.getByRole("heading", { name: "Refund requests" }) }).filter({ hasText: "No refund requests for this order." }).last(), "admin", "admin-refund-requests-card-empty");

  // order page: error then retry
  let fail = true;
  await page.route(list, (route) => (fail ? route.fulfill({ status: 500, json: { success: false, code: "INTERNAL", error: { code: "INTERNAL", message: "boom" } } }) : route.continue()));
  await page.reload({ waitUntil: "domcontentloaded" });
  const errorCard = page.locator("div").filter({ has: page.getByRole("heading", { name: "Refund requests" }) }).filter({ has: page.getByRole("button", { name: "Try again" }) }).last();
  await expect(errorCard.getByRole("button", { name: /try again|retry/i })).toBeVisible({ timeout: 90_000 });
  await shot(errorCard, "admin", "admin-refund-requests-card-error");
  fail = false;
  await errorCard.getByRole("button", { name: /try again|retry/i }).click();
  await expect(page.getByText("No refund requests for this order.")).toBeVisible();
  await page.unroute(list);

  // list page: loading skeleton
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(list, async (route) => { await gate; await route.continue(); });
  await page.goto(`${ADMIN}/orders/refunds`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "After-sales requests" })).toBeVisible();
  await shot(page, "admin", "admin-refund-list-loading", { fullPage: false });
  release();
  await expect(page.getByRole("article", { name: /^Refund request / }).first()).toBeVisible();
  await page.unroute(list);

  // list page: filtered empty state (no UNKNOWN requests)
  await page.getByLabel("Status").selectOption("UNKNOWN");
  await expect(page.getByText(/No refund requests with status/)).toBeVisible();
  await shot(page, "admin", "admin-refund-list-empty", { fullPage: false });

  // list page: error
  await page.route(list, (route) => route.fulfill({ status: 500, json: { success: false, code: "INTERNAL", error: { code: "INTERNAL", message: "boom" } } }));
  await page.getByLabel("Status").selectOption("FAILED");
  await expect(page.getByRole("button", { name: /try again|retry/i })).toBeVisible({ timeout: 90_000 });
  await shot(page, "admin", "admin-refund-list-error", { fullPage: false });
});
