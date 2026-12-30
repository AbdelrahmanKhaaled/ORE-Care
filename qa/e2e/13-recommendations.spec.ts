import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, EDITOR_CREDS, adminLogin, asAdmin } from "./helpers";

/**
 * Phase 04 in a real browser: the recommendation settings with their trial run, and the readiness of the routine data.
 * Needs the synthetic approved products of QA_FIXTURES=storefront. Set PI_SHOTS to a folder to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const SETTINGS = "/admin/recommendations/settings";
type Config = { weights: Record<string, number>; sections: Record<string, boolean>; limits: { itemsPerSection: number } };
const state = async () => (await asAdmin("get", SETTINGS)).data as { version: number; config: Config; defaults: Config };

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
/** By its earlier address, which people may have saved. */
async function open(page: Page) {
  await page.goto(`${ADMIN}/settings/recommendations`);
  await expect(page).toHaveURL(`${ADMIN}/skin-intelligence/recommendations`);
  await expect(page.getByRole("heading", { level: 1, name: "Recommendations" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save settings" })).toBeVisible();
}

test.afterAll(async () => {
  const { version, defaults } = await state();
  await asAdmin("put", SETTINGS, { expectedVersion: version, config: defaults });
});

test("n1. an editor of products cannot open the settings", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  await expect(page.getByRole("link", { name: "Recommendations" })).toHaveCount(0);
  await page.goto(`${ADMIN}/settings/recommendations`);
  await expect(page.getByRole("button", { name: "Save settings" })).toHaveCount(0);
  await expect(page.getByLabel("Skin profile", { exact: true })).toHaveCount(0);
});

test("n2. a manager tries unsaved settings, then saves them", async ({ page }) => {
  const before = await state();
  await adminLogin(page);
  await open(page);
  await expect(page.getByText("Personal suggestions are released", { exact: true })).toBeVisible();
  await page.getByLabel("Store priority").fill("0");
  await expect(page.getByText(/The shares must add up to 100/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save settings" })).toBeDisabled();
  await page.getByLabel("Skin profile", { exact: true }).fill(String(before.config.weights.profile! + before.config.weights.priority!));

  const trial = page.getByRole("region", { name: "Try it out" });
  await trial.getByRole("combobox", { name: "Skin type", exact: true }).selectOption({ index: 1 });
  await trial.getByRole("button", { name: "Show the recommendations" }).click();
  await expect(trial.getByRole("listitem").filter({ hasText: "Synthetic Cleanser" }).first()).toBeVisible();
  await trial.getByText(/^Passed every check/).click();
  await expect(trial.getByRole("columnheader", { name: "Store priority (0)" })).toBeVisible();
  expect((await state()).version, "a trial saves nothing").toBe(before.version);
  await noHorizontalOverflow(page);
  await shoot(page, "recommendations-dashboard-en");

  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Recommendation settings saved")).toBeVisible();
  await expect(page.getByText(/^Last saved .* by QA Admin$/)).toBeVisible();
  const after = await state();
  expect(after.version).toBe(before.version + 1);
  expect(after.config.weights.priority).toBe(0);
  const { data: audit } = await asAdmin("get", "/admin/audit-logs?limit=20");
  expect(audit.items.some((item: { action: string }) => item.action.includes("RECOMMENDATION"))).toBe(true);
});

test("n3. two managers cannot overwrite each other", async ({ page }) => {
  await adminLogin(page);
  await open(page);
  await page.getByLabel("Products per section").fill("6");
  const { version, config } = await state();
  const other = await asAdmin("put", SETTINGS, { expectedVersion: version, config: { ...config, limits: { ...config.limits, itemsPerSection: 10 } } });
  expect(other.status, JSON.stringify(other.body)).toBe(200);
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Load the latest settings" }).click();
  await expect(page.getByLabel("Products per section")).toHaveValue("10");
});

test("n4. an allergy leaves out every product that contains it, in Arabic too and on a small screen", async ({ page }) => {
  await adminLogin(page);
  await open(page);
  await page.getByRole("button", { name: "العربية" }).click();
  const trial = page.getByRole("region", { name: "تجربة" });
  await expect(trial).toHaveCSS("direction", "rtl");
  await trial.getByRole("combobox", { name: "نوع البشرة", exact: true }).selectOption({ index: 1 });
  const allergies = trial.getByRole("group", { name: "الحساسية" });
  await allergies.getByRole("searchbox").fill("Synthetic Base");
  await allergies.getByRole("button", { name: /مكوّن تجريبي أساسي/ }).first().click();
  await trial.getByRole("button", { name: "عرض التوصيات" }).click();
  await expect(trial.getByText(/^المستبعدة/)).toBeVisible();
  await trial.getByText(/^المستبعدة/).click();
  await expect(trial.getByRole("listitem").filter({ hasText: "كريم تجريبي" }).first()).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "recommendations-dashboard-ar");
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
});

test("n5. the readiness page shows how far the approved product data reaches", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${ADMIN}/skin-intelligence/readiness`);
  const table = page.getByRole("table", { name: "Readiness of the product data" });
  await expect(table.getByRole("row", { name: /^Cleanser \(core step\) 2 2 2/ })).toBeVisible();
  await expect(page.getByText(/^Combinations of core products: \d+ checked/)).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "routine-coverage-en");
});
