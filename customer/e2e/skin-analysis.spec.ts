import { expect, test } from "@playwright/test";

import { api, deleteSkinData, details, expectNoHorizontalOverflow, signIn } from "./skin-data";

/**
 * Skin Analysis against the real backend: a summary of the customer's own answers.
 * Test data: everything about the customer's skin is deleted before and after each run.
 */
test.describe.configure({ mode: "serial" });

const PATH = "/account/skin-analysis";
const phone = (projectName: string) => (projectName === "mobile" ? "01000000027" : "01000000026");

test.describe("skin analysis", () => {
  test.afterEach(async ({ page }) => {
    if (page.url().includes("/account")) await deleteSkinData(page);
  });

  test("needs a profile, then repeats the answers without scores or guesses", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), PATH);
    await deleteSkinData(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Fill in your skin profile first" })).toBeVisible();

    const definition = (await api<{ version: number; notice: { version: string }; screens: { questions: { key: string; options: { value: string; code: string; labelEn: string }[] }[] }[] }>(page, "GET", "/skin-profile/questionnaire")).data;
    const concern = definition.screens.flatMap((screen) => screen.questions).find((question) => question.key === "concerns")!.options.find((option) => option.code !== "NONE")!;
    const answer = async (answers: object) =>
      expect((await api(page, "PUT", "/skin-profile/answers", { questionnaireVersion: definition.version, noticeVersion: definition.notice.version, expectedProfileVersion: (await details(page)).version, answers })).status).toBe(200);
    // The choice outlives deleted skin data, so an earlier run may have left suggestions on.
    expect((await api(page, "PUT", "/skin-profile/privacy", { granted: false, noticeVersion: definition.notice.version })).status).toBe(200);
    await answer({ ageRange: "AGE_25_35", skinType: "NOT_SURE", sensitivity: "HIGH", concerns: [concern.value], allergies: { selection: ["OTHER"], ingredientIds: [] } });
    await page.reload();
    await page.getByRole("button", { name: "Create my skin analysis" }).click();

    await expect(page.getByRole("heading", { name: "Based only on your answers" })).toBeVisible();
    const report = page.getByRole("region", { name: "Skin Analysis" });
    await expect(report.getByText("Not sure")).toBeVisible();
    await expect(report.getByText(concern.labelEn, { exact: true })).toBeVisible();
    await expect(report.getByText("Another ingredient that is not in our list")).toBeVisible();
    await expect(page.getByText(/Suggestions are off/)).toBeVisible();
    const changed = page.getByText("Your answers have changed since this analysis was created.");
    await expect(changed).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    const main = await page.locator("main").innerText();
    expect(main).not.toMatch(/\bAI\b|confidence|% match|skin score/i);

    // New answers do not change this summary; the customer is offered a new one.
    const first = page.url();
    await answer({ skinType: "NOT_SURE", sensitivity: "LOW" });
    await page.reload();
    await expect(changed).toBeVisible();
    await page.getByRole("button", { name: "Update from my latest answers" }).click();
    await expect(page).not.toHaveURL(first);
    await expect(report.getByText("Rarely")).toBeVisible();
    await expect(changed).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Your analyses" }).getByRole("link")).toHaveCount(2);

    // Suggestions appear only after the customer allows them.
    expect((await api(page, "PUT", "/skin-profile/privacy", { granted: true, noticeVersion: definition.notice.version })).status).toBe(200);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Recommended Products" })).toBeVisible();
    await expect(page.getByText(/Suggestions are off/)).toHaveCount(0);

    await page.getByRole("button", { name: "العربية" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "تقييم البشرة" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "منتجات مقترحة لك" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    if (process.env.SKIN_SHOTS) await page.screenshot({ path: `${process.env.SKIN_SHOTS}/analysis-ar-${testInfo.project.name}.png`, fullPage: true });
  });

  test("another customer's analysis cannot be opened", async ({ page }, testInfo) => {
    await signIn(page, phone(testInfo.project.name), "/account");
    await page.goto(`${PATH}?id=0190a000-0000-7000-8000-000000000999`);
    await expect(page.getByRole("heading", { name: "We couldn't find this analysis" })).toBeVisible();
  });
});
