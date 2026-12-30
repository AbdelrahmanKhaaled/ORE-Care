import { expect, test, type Page } from "@playwright/test";

import { api, choose, deleteSkinData, details, expectNoHorizontalOverflow, signIn } from "./skin-data";

/**
 * The Skin Profile questionnaire against the real backend and its published version 1.
 * Test data: everything about the customer's skin is deleted before and after each run.
 */
test.describe.configure({ mode: "serial" });

const PATH = "/account/skin-profile";
// Separate from the other specs' customers so parallel runs never share a profile.
const phone = (projectName: string) => (projectName === "mobile" ? "01000000025" : "01000000024");
const step = (page: Page, name: string) => expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
const next = (page: Page, name = "Continue") => page.getByRole("button", { name, exact: true }).click();

async function answerRequiredQuestions(page: Page) {
  await step(page, "Your skin");
  await choose(page, "radio", "25–35");
  await choose(page, "radio", "Not sure");
  await next(page);
  await step(page, "Skin sensitivity");
  await choose(page, "radio", "Sometimes");
  await next(page);
  await step(page, "What would you like help with?");
  await choose(page, "checkbox", "No specific concerns");
  await next(page);
  await step(page, "Your skincare goals");
  await next(page, "Skip");
  await step(page, "Known allergies");
}

test.describe("skin profile", () => {
  test.afterEach(async ({ page }) => {
    if (page.url().includes("/account")) await deleteSkinData(page);
  });

  test("guests are asked to sign in and come back", async ({ page }) => {
    await page.goto(PATH);
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fskin-profile$/);
  });

  test("a customer answers, skips, reloads, saves, edits and deletes", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), PATH);
    await deleteSkinData(page);
    // The privacy choice is meant to outlive deleted skin data: undecided on a fresh database, "off" when run again.
    const { status } = (await api<{ personalization: { status: string } }>(page, "GET", "/skin-profile/privacy")).data.personalization;
    await page.reload();
    await page.getByRole("button", { name: "Start" }).click();

    // A required answer is asked for before going on.
    await step(page, "Your skin");
    await next(page);
    await expect(page.getByText("Please choose an answer.").first()).toBeVisible();
    await answerRequiredQuestions(page);

    // Unsaved answers survive a reload, and nothing was sent yet.
    await page.reload();
    await page.getByRole("button", { name: "Continue where you left off" }).click();
    await step(page, "Known allergies");
    expect((await details(page)).exists).toBe(false);
    await choose(page, "checkbox", "Not sure");
    await next(page);

    await step(page, "Your routine today");
    await expect(page.getByRole("group", { name: "Products you already own" })).toHaveCount(0);
    await choose(page, "radio", "A basic one");
    await expect(page.getByRole("group", { name: "Products you already own" })).toBeVisible();
    await page.getByRole("searchbox", { name: "Search for a product" }).fill("Serum");
    await page.getByRole("button", { name: /^Add .*Serum/ }).first().click();
    await expect(page.getByRole("checkbox", { name: /^I currently use .*Serum/ })).toBeChecked();
    await next(page);
    await step(page, "Your preferences");
    await next(page, "Skip");
    await step(page, "Budget and time");
    await page.getByLabel("Total budget for a routine").fill("250.50");
    await next(page);

    await step(page, "Before you save");
    for (const radio of await page.getByRole("radio").all()) await expect(radio).not.toBeChecked();
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "Save my answers" }).click();
    await expect(page.getByText("Your skin profile was saved.")).toBeVisible();
    // Saving without choosing changes nothing about it.
    await expect(page.getByText(status === "NOT_SET" ? "You haven't decided yet." : "Off. Your answers and activity are not used for suggestions.")).toBeVisible();
    const saved = await details(page);
    expect(saved.completion.status).toBe("COMPLETE");
    expect(saved.answers).toMatchObject({ skinType: "NOT_SURE", concerns: ["NONE"], allergies: { selection: ["NOT_SURE"] }, currentRoutine: "BASIC", budget: { amount: 250.5 } });

    // Editing one screen changes only that answer.
    await page.getByRole("button", { name: "Edit: Skin sensitivity" }).click();
    await choose(page, "radio", "Often");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Your skin profile was saved.")).toBeVisible();
    const edited = await details(page);
    expect(edited.answers).toEqual({ ...saved.answers, sensitivity: "HIGH" });

    // Suggestions are the customer's own choice.
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(page.getByText("On. We use your answers, and what you look at, save and buy here, to suggest products.")).toBeVisible();
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByText("Off. Your answers and activity are not used for suggestions.")).toBeVisible();

    await page.getByRole("button", { name: "Delete my skin data" }).click();
    await page.getByRole("button", { name: "Yes, delete it" }).click();
    await expect(page.getByText("Your skin data was deleted.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    expect((await details(page)).exists).toBe(false);
    expect((await api<{ items: unknown[] }>(page, "GET", "/skin-profile/owned-products")).data.items).toEqual([]);
  });

  test("a change made somewhere else is never overwritten silently", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), PATH);
    await deleteSkinData(page);
    const definition = (await api<{ version: number; notice: { version: string } }>(page, "GET", "/skin-profile/questionnaire")).data;
    const send = async (answers: object) =>
      expect(
        (
          await api(page, "PUT", "/skin-profile/answers", {
            questionnaireVersion: definition.version,
            noticeVersion: definition.notice.version,
            expectedProfileVersion: (await details(page)).version,
            answers,
          })
        ).status,
      ).toBe(200);
    await send({ ageRange: "AGE_25_35", skinType: "NOT_SURE", sensitivity: "LOW", concerns: ["NONE"], allergies: { selection: ["NONE"], ingredientIds: [] } });
    await page.reload();
    await page.getByRole("button", { name: "Edit: Skin sensitivity" }).click();
    await choose(page, "radio", "Often");
    await send({ allergies: { selection: ["OTHER"], ingredientIds: [] } });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Your profile was changed somewhere else/)).toBeVisible();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Your skin profile was saved.")).toBeVisible();
    expect((await details(page)).answers).toMatchObject({ sensitivity: "HIGH", allergies: { selection: ["OTHER"] } });
  });

  test("the whole questionnaire works in Arabic, right to left", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), PATH);
    await deleteSkinData(page);
    await page.reload();
    await page.getByRole("button", { name: "العربية" }).click();
    const heading = page.getByRole("heading", { level: 1, name: "ملف البشرة" });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS("direction", "rtl");
    await page.getByRole("button", { name: "ابدأ" }).click();
    await step(page, "بشرتك");
    await choose(page, "radio", "35 أو أكثر");
    await choose(page, "radio", "لست متأكدًا");
    // "Continue" comes first in reading order, so it is to the right of nothing and left of "Back" on the next screen.
    await next(page, "متابعة");
    await step(page, "حساسية البشرة");
    const back = (await page.getByRole("button", { name: "السابق" }).boundingBox())!;
    const forward = (await page.getByRole("button", { name: "متابعة" }).boundingBox())!;
    expect(back.x).toBeGreaterThan(forward.x);
    await choose(page, "radio", "أحيانًا");
    await next(page, "متابعة");
    await choose(page, "checkbox", "لا توجد اهتمامات محددة");
    await next(page, "متابعة");
    await next(page, "تخطي");
    await choose(page, "checkbox", "لا توجد حساسية معروفة");
    await next(page, "متابعة");
    for (let screen = 0; screen < 3; screen += 1) await next(page, "تخطي");
    await step(page, "قبل الحفظ");
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "حفظ إجاباتي" }).click();
    await expect(page.getByText("تم حفظ ملف البشرة.")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (process.env.SKIN_SHOTS) await page.screenshot({ path: `${process.env.SKIN_SHOTS}/profile-ar-${testInfo.project.name}.png`, fullPage: true });
    expect((await details(page)).completion.status).toBe("COMPLETE");
  });

  test("offers another try when the profile doesn't load", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), "/account");
    let fail = true;
    await page.route("**/skin-profile/details", (route) => (fail ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fallback()));
    await page.goto(PATH);
    await expect(page.getByText("Your skin profile didn't load")).toBeVisible();
    fail = false;
    await page.getByRole("button", { name: /try again/i }).click();
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  });
});
