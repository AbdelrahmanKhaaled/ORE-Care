import { expect, test, type Page } from "@playwright/test";

import { api, deleteSkinData, details, expectNoHorizontalOverflow, signIn } from "./skin-data";

/**
 * The routine page against the real backend. It needs the synthetic approved products and customers of the isolated QA API:
 * QA_FIXTURES=storefront (`backend/tests/mysql/storefront-fixtures.ts`).
 * Test data: routines, answers and the cart are deleted before and after each run.
 */
test.describe.configure({ mode: "serial" });

const PATH = "/account/routine";
const phone = (projectName: string) => (projectName === "mobile" ? "01000000032" : "01000000031");
const period = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const stepNames = (page: Page, name: string) => period(page, name).getByRole("heading", { level: 4 }).allTextContents();
const saved = (page: Page, text: string) => expect(page.getByText(text, { exact: true })).toBeVisible();

interface Definition {
  version: number;
  notice: { version: string };
  screens: { questions: { options: { code: string; value: string }[] | null }[] }[];
}

/** Saves answers the way the questionnaire does. */
async function answer(page: Page, answers: object) {
  const definition = (await api<Definition>(page, "GET", "/skin-profile/questionnaire")).data;
  const result = await api(page, "PUT", "/skin-profile/answers", {
    questionnaireVersion: definition.version,
    noticeVersion: definition.notice.version,
    expectedProfileVersion: (await details(page)).version,
    answers,
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
}

async function allowSuggestions(page: Page) {
  const { notice } = (await api<Definition>(page, "GET", "/skin-profile/questionnaire")).data;
  expect((await api(page, "PUT", "/skin-profile/privacy", { granted: true, noticeVersion: notice.version })).status).toBe(200);
}

const ANSWERS = { ageRange: "AGE_25_35", skinType: "NOT_SURE", sensitivity: "LOW", concerns: ["NONE"], allergies: { selection: ["NONE"], ingredientIds: [] }, budget: 300 };

/** A customer without a routine, with an empty cart. */
async function start(page: Page, projectName: string) {
  await signIn(page, phone(projectName), PATH);
  await deleteSkinData(page);
  await api(page, "DELETE", "/cart/clear");
  expect((await api<{ routine: unknown }>(page, "GET", "/routines/current")).data.routine, "deleting skin data deletes the routines").toBeNull();
}

async function shot(page: Page, name: string) {
  if (process.env.SKIN_SHOTS) await page.screenshot({ path: `${process.env.SKIN_SHOTS}/${name}.png`, fullPage: true });
}

test.describe("skin routine", () => {
  test.afterEach(async ({ page }) => {
    if (!page.url().includes("/account")) return;
    await deleteSkinData(page);
    await api(page, "DELETE", "/cart/clear");
  });

  test("guests are asked to sign in and come back", async ({ page }) => {
    await page.goto(PATH);
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Froutine$/);
  });

  test("a customer makes, changes, schedules, buys and deletes a routine", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await start(page, testInfo.project.name);

    // Without a profile there is nothing to press, only the way to the questionnaire.
    await page.reload();
    await expect(page.getByRole("link", { name: "Go to my skin profile" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create my routine" })).toHaveCount(0);

    await answer(page, ANSWERS);
    await allowSuggestions(page);
    await page.reload();
    await page.getByRole("button", { name: "Create my routine" }).click();
    await saved(page, "Your new routine is ready.");
    expect(await stepNames(page, "Morning routine")).toEqual(["Cleanser", "Moisturizer", "Sunscreen"]);
    expect(await stepNames(page, "Evening routine")).toEqual(["Cleanser", "Moisturizer"]);
    await expect(period(page, "Morning routine").getByRole("link", { name: "Synthetic Cleanser" })).toBeVisible();
    await expect(period(page, "Products to buy")).toContainText(/180(\.00)?/);
    await expectNoHorizontalOverflow(page);
    await shot(page, `routine-en-${testInfo.project.name}`);

    // Another checked product, in the morning and evening.
    await page.getByRole("button", { name: "Change product: Cleanser, Morning routine" }).click();
    const dialog = page.getByRole("dialog", { name: "Other products for: Cleanser" });
    await expect(dialog.getByRole("link", { name: "Synthetic Milk Cleanser" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, `routine-swap-${testInfo.project.name}`);
    await dialog.getByRole("button", { name: "Use in the morning and evening: Synthetic Milk Cleanser" }).click();
    await saved(page, "Your routine was updated.");
    for (const name of ["Morning routine", "Evening routine"]) await expect(period(page, name).getByRole("link", { name: "Synthetic Milk Cleanser" })).toBeVisible();

    // The customer's own times; reminders only after both a time and a time zone.
    const reminders = page.getByRole("checkbox", { name: "Remind me at these times" });
    await expect(reminders).toBeDisabled();
    await page.getByLabel("Morning time").fill("07:30");
    await page.getByLabel("Time zone").selectOption("Asia/Riyadh");
    await expect(reminders).not.toBeChecked();
    await reminders.check({ force: true });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await saved(page, "Your times were saved.");
    await page.reload();
    await expect(page.getByLabel("Morning time")).toHaveValue("07:30");
    await expect(reminders).toBeChecked();

    // One product on its own, then the rest: only what is missing goes into the cart, and asking twice adds nothing more.
    await period(page, "Morning routine").getByRole("button", { name: "Add to cart: Synthetic Sunscreen" }).click();
    await expect(period(page, "Morning routine").getByText("1 added to your cart")).toBeVisible();
    const add = page.getByRole("button", { name: "Add 3 products to cart" });
    await add.click();
    await expect(page.getByText("2 added to your cart")).toBeVisible();
    await add.click();
    await expect(page.getByText("3 already in your cart")).toBeVisible();
    expect((await api<{ items: { quantity: number }[] }>(page, "GET", "/cart")).data.items.map((item) => item.quantity)).toEqual([1, 1, 1]);

    // The routine before the change is kept and can be used again.
    await period(page, "Your routines").getByRole("button", { name: /^Open the routine from/ }).click();
    await expect(page.getByText(/^This is an earlier routine/)).toBeVisible();
    await expect(period(page, "Morning routine").getByRole("link", { name: "Synthetic Cleanser" })).toBeVisible();
    await page.getByRole("button", { name: "Use this routine again" }).click();
    await saved(page, "This routine is in use again.");
    await expect(period(page, "Morning routine").getByRole("link", { name: "Synthetic Cleanser" })).toBeVisible();

    // An allergy answer that can't be checked hides the instructions until it can.
    await answer(page, { allergies: { selection: ["NOT_SURE"], ingredientIds: [] } });
    await page.reload();
    await expect(page.getByText("Please don't follow this routine for now")).toBeVisible();
    await expect(page.getByText("The instructions are hidden until this product is checked again.")).toHaveCount(5);
    await expect(page.getByText("How to use")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Change product/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create a new routine" })).toHaveCount(0);
    await shot(page, `routine-review-${testInfo.project.name}`);

    await page.getByRole("button", { name: "Delete this routine" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await saved(page, "The routine was deleted.");
    await expect(page.getByRole("button", { name: /^Change product/ })).toHaveCount(0);
  });

  test("a full routine shows limited days and works in Arabic, right to left", async ({ page }, testInfo) => {
    await start(page, testInfo.project.name);
    const { screens } = (await api<Definition>(page, "GET", "/skin-profile/questionnaire")).data;
    const acne = screens.flatMap((screen) => screen.questions.flatMap((question) => question.options ?? [])).find((option) => option.code === "ACNE")!;
    await answer(page, { ...ANSWERS, concerns: [acne.value], routineComplexity: "COMPLETE" });
    await allowSuggestions(page);
    await page.reload();
    await page.getByRole("button", { name: "العربية" }).click();
    const heading = page.getByRole("heading", { level: 1, name: "روتين العناية ببشرتي" });
    await expect(heading).toHaveCSS("direction", "rtl");
    await page.getByRole("button", { name: "إنشاء روتيني" }).click();
    await expect(page.getByText(/^روتينك الجديد جاهز/)).toBeVisible();

    // Two evenings a week, chosen by the customer: a third can't be.
    const days = page.getByRole("group", { name: /قطرات ليلية تجريبية/ });
    await expect(days.getByRole("checkbox", { checked: true })).toHaveCount(0);
    for (const day of ["الاثنين", "الخميس"]) {
      await days.locator("label").filter({ has: page.getByRole("checkbox", { name: day }) }).click();
      await expect(days.getByRole("checkbox", { name: day })).toBeChecked();
    }
    await expect(days.getByRole("checkbox", { name: "السبت" })).toBeDisabled();
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(page.getByText("أيامك: الاثنين، الخميس")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, `routine-ar-${testInfo.project.name}`);
  });

  test("offers another try when the routine doesn't load", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name));
    let fail = true;
    await page.route("**/routines/current", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fallback()));
    await page.goto(PATH);
    await expect(page.getByText("Your routine didn't load")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: /try again/i }).click();
    await expect(page.getByRole("link", { name: "Go to my skin profile" })).toBeVisible();
  });
});
