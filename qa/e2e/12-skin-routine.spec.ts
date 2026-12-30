import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, EDITOR_CREDS, SARAH, adminLogin, asAdmin, asCustomer } from "./helpers";

/**
 * Phase 03 in a real browser: the structure of skin routines and its trial run in the dashboard, and what customers get.
 * Needs the synthetic approved products of QA_FIXTURES=storefront (`backend/tests/mysql/storefront-fixtures.ts`).
 * Set PI_SHOTS to a folder to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const TEMPLATE = "/admin/skin-routine/template";
const templateState = async () => (await asAdmin("get", TEMPLATE)).data as { current: { version: number; config: Record<"morning" | "evening", { descriptionEn: string | null }> } };

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function openRoutine(page: Page) {
  await page.goto(`${ADMIN}/skin-intelligence/routines`);
  await expect(page.getByText(/^Version \d+ in use$/)).toBeVisible();
}

test("r1. an ordinary editor can read the structure and try it, but not change it", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  await openRoutine(page);
  await expect(page.getByText(/Changing it needs/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Morning" }).getByLabel("English title")).toBeDisabled();

  const trial = page.getByRole("region", { name: "Try it out" });
  await trial.getByRole("button", { name: "Show the routine" }).click();
  await expect(trial.getByText("Every required step has a product")).toBeVisible();
  const morning = trial.getByRole("region", { name: "Morning" });
  const cleanser = morning.getByRole("listitem", { name: "Cleanser" });
  await expect(cleanser).toContainText("Synthetic Cleanser");
  // The score and what it is made of are only here, for the team.
  await cleanser.getByText("Passed every check (2)").click();
  await expect(cleanser.getByRole("row")).toHaveCount(3);
  await expect(cleanser.getByRole("columnheader", { name: "Score" })).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "routine-dashboard-en");

  // Too young for anything that is not confirmed as gentle general care; an allergy removes every product that contains it.
  await trial.getByRole("combobox", { name: "Age", exact: true }).selectOption("UNDER_18");
  await trial.getByRole("group", { name: "Allergies" }).getByRole("searchbox").fill("Synthetic Base");
  await trial.getByRole("group", { name: "Allergies" }).getByRole("button", { name: /^Synthetic Base/ }).click();
  await trial.getByRole("button", { name: "Show the routine" }).click();
  await expect(trial.getByText(/^No product passes every check/)).toBeVisible();
  await cleanser.getByText("Left out (2)").click();
  await expect(cleanser.getByText(/Contains or may contain an ingredient the customer is allergic to/)).toHaveCount(2);
});

test("r2. a manager publishes a new version that only new routines use", async ({ page }) => {
  const before = (await templateState()).current;
  const text = `Your morning steps, version ${before.version + 1}.`;
  await adminLogin(page);
  await openRoutine(page);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await page.getByRole("group", { name: "Morning" }).getByLabel("English description").first().fill(text);
  await expect(page.getByText("You have unsaved changes. Try them out before you publish them.")).toBeVisible();
  const trial = page.getByRole("region", { name: "Try it out" });
  await trial.getByRole("button", { name: "Show the routine" }).click();
  await expect(trial.getByText("Tried with your unsaved changes")).toBeVisible();
  // Nothing has changed for customers yet.
  expect((await templateState()).current.version).toBe(before.version);

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog").getByLabel("What changed (for the team)").fill("QA wording");
  await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(`Version ${before.version + 1} in use`)).toBeVisible();
  await expect(page.getByText("QA wording").first()).toBeVisible();

  // The version before it stays exactly as it was.
  await page.getByRole("button", { name: `View version ${before.version}`, exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("group", { name: "Morning" }).getByLabel("English description").first()).toHaveValue(before.config.morning.descriptionEn ?? "");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).first().click();

  const { data: audit } = await asAdmin("get", "/admin/audit-logs?limit=20");
  expect(audit.items.some((item: { action: string }) => item.action === "ROUTINE_TEMPLATE_SAVED")).toBe(true);

  // A customer's new routine uses it.
  const definition = (await asCustomer("get", "/skin-profile/questionnaire")).data;
  await asCustomer("delete", "/skin-profile/data");
  const saved = await asCustomer("put", "/skin-profile/answers", {
    questionnaireVersion: definition.version,
    noticeVersion: definition.notice.version,
    expectedProfileVersion: (await asCustomer("get", "/skin-profile/details")).data.version,
    answers: { ageRange: "AGE_25_35", skinType: "NOT_SURE", sensitivity: "LOW", concerns: ["NONE"], allergies: { selection: ["NONE"], ingredientIds: [] } },
  });
  expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  await asCustomer("put", "/skin-profile/privacy", { granted: true, noticeVersion: definition.notice.version });
  const made = await asCustomer("post", "/routines", {});
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  expect(made.data.routine.periods[0].descriptionEn).toBe(text);
  await asCustomer("delete", "/skin-profile/data", undefined, SARAH);
});

test("r3. two managers cannot overwrite each other", async ({ page }) => {
  await adminLogin(page);
  await openRoutine(page);
  const title = page.getByRole("group", { name: "Evening" }).getByLabel("English description").first();
  await title.fill("Mine");
  const { current } = await templateState();
  const other = await asAdmin("put", TEMPLATE, { expectedVersion: current.version, config: { ...current.config, evening: { ...current.config.evening, descriptionEn: "Theirs" } }, note: null });
  expect(other.status, JSON.stringify(other.body)).toBe(200);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Loading it replaces what you changed here.")).toBeVisible();
  await expect(title).toHaveValue("Mine");
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(title).toHaveValue("Theirs");
});

test("r4. the manager works in Arabic, right to left, on a small screen too", async ({ page }) => {
  await adminLogin(page);
  await openRoutine(page);
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.getByRole("link", { name: "الروتين", exact: true })).toHaveAttribute("aria-current", "page");
  const trial = page.getByRole("region", { name: "تجربة" });
  await expect(trial).toHaveCSS("direction", "rtl");
  await trial.getByRole("button", { name: "عرض الروتين" }).click();
  await expect(trial.getByText("غسول تجريبي").first()).toBeVisible();
  await noHorizontalOverflow(page);
  await shoot(page, "routine-dashboard-ar");
  await page.setViewportSize({ width: 390, height: 844 });
  await noHorizontalOverflow(page);
  await shoot(page, "routine-dashboard-ar-small");
});

test("r5. a product says whether it is confirmed for gentle general care", async ({ page }) => {
  const { data } = await asAdmin("get", "/admin/products?search=Synthetic%20Cream");
  await adminLogin(page);
  await page.goto(`${ADMIN}/products/${data.items[0].id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: "Product Intelligence" }).click();
  await expect(page.getByRole("combobox", { name: "Gentle general care", exact: true })).toHaveValue("SUITABLE");
  await expect(page.getByText(/customers under 18 or of unknown age/)).toBeVisible();
});
