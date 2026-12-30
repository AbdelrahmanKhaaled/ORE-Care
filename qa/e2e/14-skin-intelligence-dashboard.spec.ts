import path from "node:path";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, EDITOR_CREDS, adminLogin, asAdmin, call } from "./helpers";

/**
 * Phase 05 in a real browser against the isolated QA API and MySQL: overview, readiness, approvals, analytics, health,
 * limits and history. Needs the synthetic approved products of QA_FIXTURES=storefront. Set PI_SHOTS to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const BASE = `${ADMIN}/skin-intelligence`;
const API_BASE = "/admin/skin-intelligence";
const ROUTINE_SETTINGS = "/admin/skin-routine/settings";

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
const heading = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const nav = (page: Page) => page.getByRole("navigation", { name: "Skin Intelligence pages" });

test.afterAll(async () => {
  const { version, defaults } = (await asAdmin("get", ROUTINE_SETTINGS)).data;
  await asAdmin("put", ROUTINE_SETTINGS, { expectedVersion: version, config: defaults });
});

test("d1. every number of the overview opens a list with exactly that many products", async ({ page }) => {
  const { catalogue, release } = (await asAdmin("get", `${API_BASE}/overview`)).data;
  await adminLogin(page);
  await page.goto(BASE);
  await heading(page, "Skin Intelligence");
  const counts = page.getByRole("region", { name: "Catalogue now" });
  for (const [label, key] of [["Approved", "approved"], ["Usable in routines", "routineEligible"], ["Ingredients missing", "missingIngredients"], ["Complete information", "complete"]] as const) {
    const tile = counts.getByRole("link", { name: new RegExp(`^${label}`) });
    await expect(tile).toContainText(String(catalogue[key]));
    await tile.click();
    await expect(page.getByRole("status").filter({ hasText: / products$/ })).toHaveText(`${catalogue[key]} products`);
    await page.goBack();
    await expect(counts).toBeVisible();
  }
  const status = page.getByRole("region", { name: "Release status" });
  await expect(status.getByText(release.skinRoutine ? "On" : "Off", { exact: true }).first()).toBeVisible();
  await expect(status.getByRole("button")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await shoot(page, "si-overview-en");
});

test("d2. an editor of products sees only their pages, and the API refuses the others as well", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  await page.goto(BASE);
  await heading(page, "Skin Intelligence");
  await expect(nav(page).getByRole("link")).toHaveText(["Overview", "Product intelligence", "Catalogue readiness", "Approval center", "Questionnaire", "Routines"]);
  await expect(page.getByText(/needs the “View Analytics” permission/)).toBeVisible();
  for (const address of ["recommendation-analytics", "routine-analytics", "health", "history", "recommendations"]) {
    await page.goto(`${BASE}/${address}`);
    await expect(page.getByRole("main").getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  }
  const { data } = await call("post", "/auth/admin/login", null, EDITOR_CREDS);
  for (const address of ["analytics/recommendations", "analytics/routines", "analytics/questionnaire", "health", "jobs", "exports/routines.csv"]) {
    expect((await call("get", `${API_BASE}/${address}`, data.tokens.accessToken)).status, address).toBe(403);
  }
});

test("d3. readiness is filtered by the address, and the approval center leads to the product", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${BASE}/readiness?reviewStatus=APPROVED`);
  const list = page.getByRole("table", { name: "Products" });
  await expect(list.getByRole("row").nth(1)).toContainText("Approved");
  await page.getByRole("combobox", { name: "Routine step", exact: true }).selectOption({ label: "Cleanser" });
  await expect(page).toHaveURL(/reviewStatus=APPROVED/);
  await expect(page).toHaveURL(/routineStepId=/);
  await expect(page.getByRole("status").filter({ hasText: / products$/ })).toHaveText("2 products");
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: / products$/ })).toHaveText("2 products");
  await noHorizontalOverflow(page);
  await shoot(page, "si-readiness-en");

  await page.goto(`${BASE}/approvals`);
  await page.getByRole("button", { name: "Not started", exact: true }).click();
  await expect(page).toHaveURL(/queue=start/);
  const first = page.getByRole("table", { name: "Products" }).getByRole("link").first();
  await expect(first).toBeVisible();
  await shoot(page, "si-approvals-en");
  await first.click();
  await expect(page.getByRole("tab", { name: "Product Intelligence", selected: true })).toBeVisible();
  await expect(page.getByRole("form", { name: "Product Intelligence" })).toBeVisible();
});

test("d4. what visitors did appears in the analytics after the totals are updated, and can be exported", async ({ page }) => {
  // A visitor without an account: their views and clicks are counted without anything about them.
  const { data: shown } = await call("get", "/recommendations/home", null);
  const popular = shown.sections[0];
  expect(popular, "the synthetic catalogue has a general section").toBeTruthy();
  const productId = popular.items[0].product.id;
  const events = [{ type: "IMPRESSION", contextId: popular.contextId }, { type: "CLICK", contextId: popular.contextId, productId }];
  expect((await call("post", "/recommendations/events", null, { events })).status).toBeLessThan(300);
  const before = (await asAdmin("get", `${API_BASE}/health`)).data;

  await adminLogin(page);
  await page.goto(`${BASE}/health`);
  await heading(page, "System health");
  await expect(page.getByRole("link", { name: "System health" })).toBeInViewport({ ratio: 0.95 });
  await page.getByRole("button", { name: "Update now" }).click();
  await expect(page.getByText("The totals will be updated shortly")).toBeVisible();
  await expect.poll(async () => (await asAdmin("get", `${API_BASE}/health`)).data.refresh.lastRefreshAt, { timeout: 60_000 }).not.toBe(before.refresh.lastRefreshAt);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("table", { name: "Tasks", exact: true }).getByRole("row", { name: /^Update totals/ })).toBeVisible();
  await expect(page.getByText("Tasks can concern a customer, so their contents are never shown here.", { exact: false })).toBeVisible();
  await shoot(page, "si-health-en");

  const { totals } = (await asAdmin("get", `${API_BASE}/analytics/recommendations`)).data;
  expect(totals.views).toBeGreaterThan(0);
  expect(totals.clicks).toBeGreaterThan(0);
  await page.goto(`${BASE}/recommendation-analytics`);
  await heading(page, "Recommendation analytics");
  await expect(page.getByRole("region", { name: "Sections seen over time" }).locator(".recharts-bar-rectangle").first()).toBeVisible();
  await expect(page.getByRole("table", { name: "Products", exact: false }).first()).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "si-recommendation-analytics-en");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).first().click()]);
  expect(file.suggestedFilename()).toMatch(/^recommendations-\d{4}-\d\d-\d\d\.csv$/);
  const text = await readFile((await file.path())!, "utf8");
  expect(text.startsWith("\uFEFF")).toBe(true);
  expect(text.split("\r\n").length).toBeGreaterThan(2);
  const { items } = (await asAdmin("get", "/admin/audit-logs?area=SKIN_INTELLIGENCE&limit=20")).data;
  expect(items.map((item: { action: string }) => item.action)).toEqual(expect.arrayContaining(["INTELLIGENCE_REPORT_EXPORTED", "RECOMMENDATION_REFRESH_REQUESTED"]));
});

test("d5. questionnaire and routine numbers show what is not known as not known", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${BASE}/questionnaire`);
  await expect(page.getByText("how many of them finished")).toBeVisible();
  await expect(page.getByText(/^Published version \d+$/)).toBeVisible();
  await page.goto(`${BASE}/routine-analytics`);
  await heading(page, "Routine analytics");
  await expect(page.getByRole("region", { name: "Routines now" })).toBeVisible();
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByLabel("From").fill("2020-01-01");
  await expect(page.getByRole("alert").filter({ hasText: "366 days" })).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "si-routine-analytics-en");
});

test("d6. two managers cannot overwrite each other's limits, and the change is in the history", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${BASE}/routines`);
  const limits = page.getByRole("region", { name: "Limits" });
  const perDay = limits.getByLabel("New routines and replaced products per customer and day");
  await perDay.fill("40");
  const { version, config } = (await asAdmin("get", ROUTINE_SETTINGS)).data;
  expect((await asAdmin("put", ROUTINE_SETTINGS, { expectedVersion: version, config: { ...config, changesPerDay: 20 } })).status).toBe(200);
  await limits.getByRole("button", { name: "Save limits" }).click();
  await limits.getByRole("button", { name: "Load the latest values" }).click();
  await expect(perDay).toHaveValue("20");
  await perDay.fill("25");
  await limits.getByRole("button", { name: "Save limits" }).click();
  await expect(page.getByText("Limits saved")).toBeVisible();

  await page.goto(`${BASE}/history`);
  await heading(page, "Skin Intelligence history");
  await expect(page.getByRole("row", { name: /Routine settings updated/i }).first()).toBeVisible();
  await expect(page.getByRole("row", { name: /Admin signed in/ })).toHaveCount(0);
});

test("d7. every page works in Arabic, from right to left, and on a small screen", async ({ page }) => {
  await adminLogin(page);
  await page.goto(BASE);
  await page.getByRole("button", { name: "العربية" }).first().click();
  const pages = [["", "ذكاء البشرة"], ["/readiness", null], ["/approvals", null], ["/questionnaire", null], ["/routine-analytics", "تحليلات الروتين"], ["/recommendation-analytics", null], ["/health", "حالة النظام"]] as const;
  for (const [address, title] of pages) {
    await page.goto(BASE + address);
    const top = page.getByRole("heading", { level: 1 });
    await expect(top).toBeVisible();
    if (title) await expect(top).toHaveText(title);
    await expect(top).toHaveCSS("direction", "rtl");
    await expect(top).toHaveText(/[\u0600-\u06FF]/);
    await expect(page.getByRole("main").getByRole("status").filter({ hasText: /Loading|جار/ })).toHaveCount(0);
    await noHorizontalOverflow(page);
    await shoot(page, `si${address.replace("/", "-") || "-overview"}-ar`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [address] of pages) {
    await page.goto(BASE + address);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("main").getByRole("status").filter({ hasText: /Loading|جار/ })).toHaveCount(0);
    await noHorizontalOverflow(page);
  }
  await shoot(page, "si-health-ar-small");
});
