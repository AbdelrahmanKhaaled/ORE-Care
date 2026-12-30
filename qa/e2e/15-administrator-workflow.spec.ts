import path from "node:path";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { ADMIN, API_ROOT, EDITOR_CREDS, adminLogin, api, asAdmin, call } from "./helpers";
import { ensureRestrictedAdmin } from "./db";

/**
 * Phase 06 in a real browser: the whole way of one product through Skin Intelligence, from INBUCO to approval, use, reports,
 * a later change and a new approval; and all eleven pages for every kind of administrator, in both languages and on a small
 * screen. Needs QA_FIXTURES=storefront and QA_DATABASE_URL. Everything is synthetic. Set PI_SHOTS to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const BASE = "/admin/product-intelligence";
const PAGES = ["", "/library", "/readiness", "/approvals", "/questionnaire", "/routines", "/routine-analytics", "/recommendations", "/recommendation-analytics", "/health", "/history"];
const REVIEWER = { email: "reviewer@qa.test", password: "Admin@123456" };
/** Looks like a spreadsheet formula on purpose: the export must not let it run. */
const NAME = "=1+1 Synthetic Night Balm";
const erp = {
  id: "qa-workflow-1", sku: "QA-WORKFLOW-1", barcode: "6281000000015", nameAr: "بلسم ليلي تجريبي", nameEn: NAME, descriptionAr: null, descriptionEn: null, brand: "QA Brand", categoryId: null, imageUrl: null,
  price: 45, currency: "SAR", pricesIncludeVat: true, vatRate: 15, available: 20, branches: [], active: true, updatedAt: "",
};
let id = "";

/** The signed notification that INBUCO sends when a product changes. */
async function inbucoSends(changes: Partial<Record<keyof typeof erp, unknown>> = {}) {
  Object.assign(erp, changes, { updatedAt: new Date().toISOString() });
  const raw = JSON.stringify({ event: "product.updated", storeId: "qa-conn", sentAt: erp.updatedAt, data: [erp] });
  const response = await (await api()).post(`${API_ROOT}/api/integrations/inbuco/notifications`, {
    data: raw,
    headers: { "content-type": "application/json", "x-webhook-event": "product.updated", "x-api-key": "qa-notify-key", "x-signature": createHmac("sha256", "qa-webhook-secret").update(raw).digest("hex") },
  });
  expect(response.status(), await response.text()).toBe(200);
}
const intelligence = async () => (await asAdmin("get", `${BASE}/products/${id}`)).data;
const tokenOf = async (credentials: { email: string; password: string }) => (await call("post", "/auth/admin/login", null, credentials)).data.tokens.accessToken as string;
const region = (scope: Page | Locator, name: string) => scope.getByRole("region", { name, exact: true });
const select = (scope: Page | Locator, name: string) => scope.getByRole("combobox", { name, exact: true });

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function openProduct(page: Page) {
  await page.goto(`${ADMIN}/products/${id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Product Intelligence" }).click();
  const form = page.getByRole("form", { name: "Product Intelligence" });
  await expect(form).toBeVisible();
  return form;
}
async function submit(page: Page) {
  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("Pending review", { exact: true }).first()).toBeVisible();
}
async function approve(page: Page) {
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
}

test.beforeAll(async () => {
  const created = await asAdmin("post", "/admin/users/admins", { fullName: "QA Reviewer", ...REVIEWER, phone: "+201000000008", role: "ADMIN", permissions: ["PRODUCTS_VIEW", "PRODUCT_INTELLIGENCE_APPROVE", "ANALYTICS_VIEW"] });
  expect([201, 409], JSON.stringify(created.body)).toContain(created.status);
  await inbucoSends();
  id = (await asAdmin("get", "/admin/products?search=QA-WORKFLOW-1")).data.items[0].id;
});

test("w1. steps 1 to 8: an editor describes a product from INBUCO, relates it, checks the rules and submits it", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  const form = await openProduct(page);
  await expect(page.getByRole("heading", { name: NAME }).first()).toBeVisible();
  await select(form, "Classification").selectOption("FACE_SKINCARE");

  const suitability = region(form, "Skin Suitability");
  await suitability.getByRole("button", { name: "Oily Skin", exact: true }).click();
  await suitability.getByRole("button", { name: "Acne & Blemishes", exact: true }).click();
  await suitability.getByRole("button", { name: /Hydration/ }).first().click();
  await select(suitability, "Sensitive skin").selectOption("SUITABLE");

  const ingredients = region(form, "Ingredients and Allergens");
  for (const name of ["Synthetic Base", "Synthetic Carrier"]) {
    await ingredients.getByRole("searchbox", { name: /Search ingredients/ }).fill(name);
    await ingredients.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  }
  await select(ingredients, "Ingredient list status").selectOption("COMPLETE");
  await select(ingredients, "Allergen statement").selectOption("NONE_DECLARED");

  const routine = region(form, "Routine Configuration");
  await select(routine, "Routine step").selectOption({ label: "Moisturizer" });
  await select(routine, "How often").selectOption("DAILY");
  await routine.getByLabel("English instructions").fill("Synthetic instructions for testing.");
  await routine.getByLabel("Arabic instructions").fill("تعليمات اختبار فقط.");
  await select(region(form, "Warnings and Restrictions"), "Restrictions").selectOption("NONE");
  await region(form, "Recommendation Settings").getByRole("switch", { name: "Can be used in routines" }).click();
  await form.getByRole("spinbutton", { name: "Priority", exact: true }).fill("90");

  const similar = region(form, "Similar Products");
  await similar.getByRole("searchbox").fill("Synthetic Cream");
  await similar.getByRole("button", { name: /Synthetic Cream/ }).click();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByText("You have unsaved changes")).toBeHidden();
  await expect(similar).toContainText("Synthetic Cream");
  await expect(page.getByText("100% complete").first()).toBeVisible();

  // The shared, approved rule is what lets this product be used with the others. An editor sees it, but cannot approve one.
  await page.goto(`${ADMIN}/skin-intelligence/library`);
  await page.getByRole("tab", { name: "Compatibility rules" }).click();
  const rule = page.getByRole("row", { name: /Synthetic Base.*Synthetic Carrier|Synthetic Carrier.*Synthetic Base/ }).first();
  await expect(rule).toContainText("Approved");

  await openProduct(page);
  await submit(page);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  const { review, eligibility } = await intelligence();
  expect(eligibility.routine.eligible).toBe(false);
  expect((await call("post", `${BASE}/products/${id}/approve`, await tokenOf(EDITOR_CREDS), { expectedVersion: review.version })).status).toBe(403);
});

test("w2. step 9: a reviewer with the permission approves it from the approval center, and cannot edit it", async ({ page }) => {
  await adminLogin(page, REVIEWER);
  await page.goto(`${ADMIN}/skin-intelligence/approvals`);
  await page.getByRole("table", { name: "Products" }).getByRole("link", { name: NAME }).click();
  await expect(page.getByRole("tab", { name: "Product Intelligence", selected: true })).toBeVisible();
  const { review } = await intelligence();
  await approve(page);
  const token = await tokenOf(REVIEWER);
  expect((await call("patch", `${BASE}/products/${id}`, token, { expectedVersion: review.version + 1, changes: { adminPriority: 1 } })).status).toBe(403);
  // An approval of a version that is no longer the latest is refused.
  expect((await call("post", `${BASE}/products/${id}/approve`, token, { expectedVersion: review.version })).status).toBe(409);
  expect((await intelligence()).eligibility.routine.eligible).toBe(true);
});

test("w3. steps 10 to 12: it is ready, and both previews choose it", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${ADMIN}/skin-intelligence/readiness?reviewStatus=APPROVED`);
  await expect(page.getByRole("table", { name: "Products" }).getByRole("row", { name: /Synthetic Night Balm/ })).toContainText("Approved");

  await page.goto(`${ADMIN}/skin-intelligence/routines`);
  let trial = region(page, "Try it out");
  await select(trial, "Skin type").selectOption({ label: "Oily Skin" });
  await trial.getByRole("button", { name: "Show the routine" }).click();
  await expect(region(trial, "Morning").getByRole("listitem", { name: "Moisturizer" })).toContainText("Synthetic Night Balm");

  await page.goto(`${ADMIN}/skin-intelligence/recommendations`);
  trial = region(page, "Try it out");
  await select(trial, "Skin type").selectOption({ label: "Oily Skin" });
  await trial.getByRole("button", { name: "Show the recommendations" }).click();
  await expect(trial.getByRole("listitem").filter({ hasText: "Synthetic Night Balm" }).first()).toBeVisible();
});

test("w4. steps 13 to 16: reports, tasks, a safe export and the history", async ({ page }) => {
  await adminLogin(page);
  for (const address of ["routine-analytics", "recommendation-analytics", "health"]) {
    await page.goto(`${ADMIN}/skin-intelligence/${address}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
  await expect(page.getByRole("table", { name: "Tasks", exact: true })).toBeVisible();

  await page.goto(`${ADMIN}/skin-intelligence/readiness?reviewStatus=APPROVED`);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).first().click()]);
  const text = await readFile((await file.path())!, "utf8");
  const line = text.split("\r\n").find((row) => row.includes("Synthetic Night Balm"))!;
  expect(line, "a name that looks like a formula is written as text").toContain("'=1+1 Synthetic Night Balm");
  expect(text).not.toMatch(/(^|,)"?[=@]/m);
  for (const personal of ["Sarah", "@qa.test", "+2010", "1000000011"]) expect(text).not.toContain(personal);

  await page.goto(`${ADMIN}/skin-intelligence/history`);
  await expect(page.getByRole("row", { name: /Product approved/ }).first()).toContainText("QA Reviewer");
  await expect(page.getByRole("row", { name: /export/i }).first()).toBeVisible();
});

test("w5. steps 17 and 18: an edit and a new barcode from INBUCO each withdraw the approval until it is checked again", async ({ page }) => {
  await adminLogin(page);
  const form = await openProduct(page);
  await select(region(form, "Skin Suitability"), "Sensitive skin").selectOption("NOT_SUITABLE");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  expect((await intelligence()).eligibility.routine).toMatchObject({ eligible: false, reasons: ["NOT_APPROVED"] });
  await submit(page);
  await approve(page);

  await inbucoSends({ price: 44, available: 12, nameEn: `${NAME} 50 ml` });
  expect((await intelligence()).review).toMatchObject({ status: "APPROVED", approvalCurrent: true });
  await inbucoSends({ barcode: "6281000000022" });
  expect((await intelligence()).review).toMatchObject({ status: "PENDING_REVIEW", approvalCurrent: false });
  await page.goto(`${ADMIN}/skin-intelligence/approvals`);
  await expect(page.getByRole("table", { name: "Products" }).getByRole("row", { name: /Synthetic Night Balm/ })).toBeVisible();
  await openProduct(page);
  await expect(page.getByText(/The ERP changed the barcode of this product/).first()).toBeVisible();
  await shoot(page, "wf-barcode-changed-en");
  await approve(page);
  expect((await intelligence()).eligibility.routine.eligible).toBe(true);
  await inbucoSends({ active: false });
});

test("w6. all eleven pages for a super administrator, a reviewer, an editor and an administrator without permissions", async ({ page }) => {
  const people = [
    { who: { email: await ensureRestrictedAdmin(), password: "Admin@123456" }, open: [] as string[] },
    { who: REVIEWER, open: ["", "/library", "/readiness", "/approvals", "/questionnaire", "/routines", "/routine-analytics", "/recommendation-analytics"] },
    { who: EDITOR_CREDS, open: ["", "/library", "/readiness", "/approvals", "/questionnaire", "/routines"] },
  ];
  for (const { who, open } of people) {
    await page.context().clearCookies();
    await adminLogin(page, who);
    for (const address of PAGES) {
      await page.goto(`${ADMIN}/skin-intelligence${address}`);
      const denied = page.getByRole("main").getByText("You don't have access to this page");
      if (open.includes(address)) {
        await expect(page.getByRole("navigation", { name: "Skin Intelligence pages" }), `${who.email} ${address}`).toBeVisible();
        await expect(page.getByRole("heading", { level: 1 }), `${who.email} ${address}`).toBeVisible();
        await expect(denied, `${who.email} ${address}`).toHaveCount(0);
      } else {
        await expect(denied, `${who.email} ${address}`).toBeVisible();
      }
    }
  }
  const nobody = await tokenOf(people[0]!.who);
  for (const url of [
    "/admin/skin-intelligence/overview", "/admin/skin-intelligence/readiness", "/admin/skin-intelligence/health", "/admin/skin-intelligence/analytics/routines", "/admin/skin-intelligence/exports/catalogue.csv",
    `${BASE}/products/${id}`, `${BASE}/compatibility-rules`, "/admin/skin-routine/template", "/admin/skin-routine/settings", "/admin/recommendations/settings", "/admin/skin-questionnaire", "/admin/audit-logs?area=SKIN_INTELLIGENCE",
  ]) expect([403, 404], url).toContain((await call("get", url, nobody)).status);
  expect((await call("get", "/admin/skin-intelligence/health", nobody)).status).toBe(403);
});

test("w7. all eleven pages on a large and a small screen, in Arabic too (except the shared audit log); loading and errors are said, and can be retried", async ({ page }) => {
  await adminLogin(page);
  for (const [language, direction] of [["en", "ltr"], ["ar", "rtl"]] as const) {
    if (language === "ar") {
      await page.goto(`${ADMIN}/skin-intelligence`);
      await page.getByRole("button", { name: "العربية" }).first().click();
    }
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const address of PAGES) {
        await page.goto(`${ADMIN}/skin-intelligence${address}`);
        const heading = page.getByRole("heading", { level: 1 });
        await expect(heading, address).toBeVisible();
        // The history is the audit log that the whole dashboard shares. It exists in English only.
        await expect(heading).toHaveCSS("direction", address === "/history" ? "ltr" : direction);
        await expect(page.getByRole("main").getByRole("status").filter({ hasText: /Loading|جار/ })).toHaveCount(0);
        await noHorizontalOverflow(page);
        await shoot(page, `wf${address.replace("/", "-") || "-overview"}-${language}-${width}`);
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ADMIN}/skin-intelligence`);
  await page.getByRole("button", { name: "English" }).first().click();

  let fail = true;
  await page.route("**/admin/skin-intelligence/health", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    return fail ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, message: "Synthetic", code: "INTERNAL_ERROR", error: { code: "INTERNAL_ERROR", message: "Synthetic" } }) }) : route.continue();
  });
  await page.goto(`${ADMIN}/skin-intelligence/health`);
  await expect(page.getByRole("main").getByRole("status").first()).toBeVisible();
  const retry = page.getByRole("button", { name: /Try again|Retry/ }).first();
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(page.getByRole("table", { name: "Tasks", exact: true })).toBeVisible();
});
