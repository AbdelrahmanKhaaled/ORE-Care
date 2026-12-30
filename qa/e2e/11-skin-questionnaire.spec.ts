import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN, AHMED, CUSTOMER, EDITOR_CREDS, SARAH, adminLogin, asAdmin, asCustomer, customerLogin } from "./helpers";

/**
 * Phase 02 in a real browser against the isolated QA API and MySQL: managing the skin questionnaire, what customers then
 * see, and the audited access to a customer's answers. Set PI_SHOTS to a folder to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const ADMIN_QUESTIONNAIRE = "/admin/skin-questionnaire";
interface Definition {
  version: number;
  notice: { version: string };
  screens: Array<{ key: string; titleEn: string; questions: Array<{ key: string }> }>;
}
const published = async () => (await asCustomer("get", "/skin-profile/questionnaire")).data as Definition;

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function openQuestionnaire(page: Page) {
  await page.goto(`${ADMIN}/skin-intelligence/questionnaire`);
  await expect(page.getByText(/^Published version \d+$/)).toBeVisible();
}

async function answer(who: typeof SARAH | typeof AHMED) {
  const definition = await published();
  const { data } = await asCustomer("get", "/skin-profile/details", undefined, who);
  const { status } = await asCustomer(
    "put",
    "/skin-profile/answers",
    {
      questionnaireVersion: definition.version,
      noticeVersion: definition.notice.version,
      expectedProfileVersion: data.version,
      answers: { ageRange: "AGE_25_35", skinType: "NOT_SURE", sensitivity: "HIGH", concerns: ["NONE"], allergies: { selection: ["OTHER"], ingredientIds: [] } },
    },
    who
  );
  expect(status).toBe(200);
}

test("q1. an ordinary catalogue editor can read the questionnaire but not change it", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  await openQuestionnaire(page);
  await expect(page.getByText(/Editing it needs/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Save draft|Publish/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "5. Known allergies" })).toBeVisible();
});

test("q2. a manager prepares, previews and publishes a new version that customers see at once", async ({ page }) => {
  const before = await published();
  await adminLogin(page);
  await openQuestionnaire(page);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();

  await page.getByText(/^Screen 4: /).click();
  const goals = page.getByRole("group", { name: /^Screen 4: / });
  await goals.getByLabel("English title").first().fill("Goals for your skin");
  await goals.getByLabel("Arabic title").first().fill("أهداف بشرتك");
  await page.getByText(/^Screen 7: /).click();
  const fragrance = page.getByRole("group", { name: /^Screen 7: / }).getByRole("listitem").filter({ hasText: "fragrance" });
  await fragrance.getByRole("switch", { name: "Ask this question" }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Last saved .* by QA Admin/)).toBeVisible();
  // A draft changes nothing for customers.
  expect((await published()).version).toBe(before.version);

  await page.getByRole("button", { name: "Preview" }).click();
  const preview = page.getByRole("dialog");
  await expect(preview.getByText("This is your saved draft, as customers would see it.")).toBeVisible();
  await expect(preview.getByRole("heading", { name: "4. Goals for your skin" })).toBeVisible();
  await expect(preview.getByText("Fragrance", { exact: false })).toHaveCount(0);
  await shoot(page, "questionnaire-preview-en");
  await preview.getByRole("button", { name: "Close" }).first().click();

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(`Published version ${before.version + 1}`)).toBeVisible();
  const after = await published();
  expect(after.version).toBe(before.version + 1);
  expect(after.screens.flatMap((screen) => screen.questions.map((question) => question.key))).not.toContain("fragrance");
  // The earlier version stays readable exactly as it was.
  const earlier = (await asCustomer("get", `/skin-profile/questionnaire/versions/${before.version}`)).data as Definition;
  expect(earlier.screens[3]!.titleEn).toBe(before.screens[3]!.titleEn);
});

test("q3. two managers cannot overwrite each other", async ({ page }) => {
  await adminLogin(page);
  await openQuestionnaire(page);
  await page.getByText(/^Screen 1: /).click();
  await page.getByRole("group", { name: /^Screen 1: / }).getByLabel("English title").first().fill("Mine");

  const state = (await asAdmin("get", ADMIN_QUESTIONNAIRE)).data;
  await asAdmin("put", `${ADMIN_QUESTIONNAIRE}/draft`, { expectedRevision: 0, config: state.current.config });
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Someone else changed this/)).toBeVisible();
  await expect(page.getByRole("group", { name: "Screen 1: Mine" })).toBeVisible();
  await page.getByRole("button", { name: "Load the latest version" }).click();
  await expect(page.getByText("Screen 1: Your skin")).toBeVisible();
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard draft" }).click();
  await expect(page.getByText(/^No draft/)).toBeVisible();
});

test("q4. the manager works in Arabic, right to left", async ({ page }) => {
  await adminLogin(page);
  await openQuestionnaire(page);
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.getByRole("link", { name: "أسئلة البشرة", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByText(/^الشاشة 5: /).click();
  const allergies = page.getByRole("group", { name: /^الشاشة 5: / });
  await expect(allergies.getByText(/ضروري لاقتراحات آمنة/)).toBeVisible();
  expect(await allergies.evaluate((element) => getComputedStyle(element).direction)).toBe("rtl");
  await expect(allergies.getByRole("switch")).toHaveCount(0);
  await noHorizontalOverflow(page);
  await shoot(page, "questionnaire-editor-ar");
  await page.getByRole("button", { name: "English" }).click();
});

test("q5. a customer sees the new wording in the storefront", async ({ page }) => {
  await customerLogin(page, AHMED);
  await page.goto(`${CUSTOMER}/account/skin-profile`);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Your skin", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await answer(AHMED);
  await page.reload();
  await expect(page.getByRole("region", { name: "Goals for your skin" })).toBeVisible();
});

test("q6. a customer's answers need their own permission, and every opening is recorded without the answers", async ({ page }) => {
  await answer(SARAH);
  const { data: users } = await asAdmin("get", "/admin/users?search=sarah");
  const id = users.items[0].id as string;
  expect(JSON.stringify((await asAdmin("get", `/admin/users/${id}`)).data)).not.toContain("HIGH");

  await adminLogin(page);
  await page.goto(`${ADMIN}/users/${id}`);
  await page.getByRole("button", { name: "Show answers" }).click();
  await expect(page.getByText("An ingredient that is not in the list")).toBeVisible();
  await expect(page.getByText("Not sure").first()).toBeVisible();
  await noHorizontalOverflow(page);

  const { data: audit } = await asAdmin("get", "/admin/audit-logs?limit=50");
  const entry = audit.items.find((item: { action: string }) => item.action === "SKIN_PROFILE_VIEWED");
  expect(entry).toBeTruthy();
  expect(JSON.stringify([entry.oldValue ?? null, entry.newValue ?? null])).toBe("[null,null]");
  await asCustomer("delete", "/skin-profile/data");
});
