import { expect, test, type Page } from "@playwright/test";

import { api, deleteSkinData, details, expectNoHorizontalOverflow, signIn } from "./skin-data";
import { API_URL } from "./support/catalog";

/**
 * Suggestions against the real backend. They need the synthetic approved products and customers of the isolated QA API:
 * QA_FIXTURES=storefront (`backend/tests/mysql/storefront-fixtures.ts`).
 * Test data: skin data, history, wishlist and cart of this spec's own customers are deleted before and after each test.
 */
test.describe.configure({ mode: "serial" });

const PATH = "/account/recommendations";
const phone = (projectName: string) => (projectName === "mobile" ? "01000000034" : "01000000033");
const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const released = process.env.E2E_FEATURES !== "off";

interface Definition { version: number; notice: { version: string }; screens: { questions: { options: { code: string; value: string }[] | null }[] }[] }
interface Sections { personalization: string; sections: { section: string; items: { product: { id: string; nameEn: string } }[] }[] }
const home = async (page: Page) => (await api<Sections>(page, "GET", "/recommendations/home")).data;
const listed = (data: Sections, key: string) => data.sections.find((item) => item.section === key)?.items.map((item) => item.product.nameEn) ?? [];

async function clean(page: Page) {
  await deleteSkinData(page);
  await api(page, "DELETE", "/cart/clear");
}
async function start(page: Page, projectName: string) {
  await signIn(page, phone(projectName), PATH);
  await clean(page);
  // The choice outlives deleted skin data, so an earlier run may have left suggestions on.
  await choose(page, false);
  await page.reload();
  await expect(page.getByText("Suggestions are off")).toBeVisible();
}
async function answer(page: Page, allergyIds: string[] = []) {
  const definition = (await api<Definition>(page, "GET", "/skin-profile/questionnaire")).data;
  const oily = definition.screens.flatMap((screen) => screen.questions.flatMap((question) => question.options ?? [])).find((option) => option.code === "OILY")!;
  const result = await api(page, "PUT", "/skin-profile/answers", {
    questionnaireVersion: definition.version, noticeVersion: definition.notice.version, expectedProfileVersion: (await details(page)).version,
    answers: { ageRange: "AGE_25_35", skinType: oily.value, sensitivity: "LOW", concerns: ["NONE"], allergies: { selection: [allergyIds.length > 0 ? "KNOWN" : "NONE"], ingredientIds: allergyIds } },
  });
  expect(result.status, JSON.stringify(result.data)).toBe(200);
}
async function choose(page: Page, granted: boolean) {
  const { notice } = (await api<Definition>(page, "GET", "/skin-profile/questionnaire")).data;
  expect((await api(page, "PUT", "/skin-profile/privacy", { granted, noticeVersion: notice.version })).status).toBe(200);
}
async function shot(page: Page, name: string) {
  if (process.env.SKIN_SHOTS) await page.screenshot({ path: `${process.env.SKIN_SHOTS}/${name}.png`, fullPage: true });
}
/** Until the page has its suggestions, so the session is restored: leaving earlier would cut off the renewal of the sign-in. */
async function openHere(page: Page, slug: string) {
  const answered = page.waitForResponse((response) => response.url().includes("/recommendations/products/") && response.request().method() === "GET");
  await page.goto(`/products/${slug}`);
  await answered;
}
/** The visit is recorded after the page has its suggestions. */
const recorded = (page: Page) => page.waitForResponse((response) => response.url().endsWith("/recommendations/events") && (response.request().postData() ?? "").includes("PRODUCT_VIEW"));

test.describe("released", () => {
  test.skip(!released, "Needs a server with the features on");
  test.afterEach(async ({ page }) => {
    if (page.url().includes("/account")) await clean(page);
  });

  test("a visitor gets nothing personal and nothing is sent about what they look at", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (request) => { if (request.url().endsWith("/recommendations/events")) sent.push(request.postData() ?? ""); });
    await page.goto(PATH);
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Frecommendations$/);
    await openHere(page, "synthetic-0");
    await expect(section(page, "Similar products").getByRole("link", { name: "Synthetic Milk Cleanser", exact: true })).toBeVisible();
    await section(page, "Similar products").scrollIntoViewIfNeeded();
    await page.waitForTimeout(1_200);
    expect(sent.some((body) => body.includes("PRODUCT_VIEW"))).toBe(false);
    await expect(page.getByRole("button", { name: /^Not interested/ })).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test("a customer allows suggestions, corrects them, and takes everything back", async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const project = testInfo.project.name;
    await start(page, project);
    // Before the permission a visit leaves nothing behind.
    await openHere(page, "synthetic-2");
    await expect(page.getByRole("heading", { level: 1, name: "Synthetic Cream" })).toBeVisible();
    await page.goto(PATH);
    await page.getByText("How your information is used").click();
    await page.getByRole("button", { name: "Agree and turn on" }).click();
    await expect(page.getByText("Nothing personal to suggest yet")).toBeVisible();
    expect(listed(await home(page), "RECENTLY_VIEWED")).toEqual([]);

    await answer(page);
    await page.reload();
    const forYou = section(page, "Recommended for you");
    await expect(forYou.getByRole("link", { name: "Synthetic Cleanser", exact: true })).toBeVisible();
    await expect(page.getByText("Chosen from your answers and activity. This is not medical advice.")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, `recommendations-en-${project}`);

    // Refusing one hides it now and next time, until it is undone.
    await forYou.getByRole("button", { name: "Not interested in Synthetic Cream" }).click();
    await expect(page.getByText("We won't suggest Synthetic Cream for a while.")).toBeVisible();
    expect(listed(await home(page), "FOR_YOU")).not.toContain("Synthetic Cream");
    await page.getByRole("button", { name: "Undo: suggest Synthetic Cream again" }).click();
    await expect(forYou.getByRole("link", { name: "Synthetic Cream", exact: true })).toBeVisible();
    expect(listed(await home(page), "FOR_YOU")).toContain("Synthetic Cream");

    // A visit shows up in the customer's own list, on the home page too.
    const visit = recorded(page);
    await openHere(page, "synthetic-3");
    expect((await visit).status()).toBe(202);
    await page.goto("/");
    await expect(section(page, "Recently viewed").getByRole("link", { name: "Synthetic Sunscreen", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, `recommendations-home-${project}`);

    await page.goto(PATH);
    await page.getByRole("button", { name: "Delete my viewing history" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Your viewing history was deleted.")).toBeVisible();
    await expect(section(page, "Recently viewed")).toHaveCount(0);

    // Without permission there is nothing personal left.
    await choose(page, false);
    await page.reload();
    await expect(page.getByText("Suggestions are off")).toBeVisible();
    await expect(section(page, "Recommended for you")).toHaveCount(0);
  });

  test("a declared allergy removes every product that contains it", async ({ page }, testInfo) => {
    await start(page, testInfo.project.name);
    await choose(page, true);
    const { items } = (await api<{ items: { id: string; nameEn: string }[] }>(page, "GET", "/skin-profile/ingredients?search=Synthetic")).data;
    await answer(page, [items.find((item) => item.nameEn === "Synthetic Base")!.id]);
    const data = await home(page);
    expect(data.sections.flatMap((item) => item.items.map((entry) => entry.product.nameEn)).filter((name) => name?.startsWith("Synthetic"))).toEqual([]);
    await page.reload();
    await expect(page.getByText("Nothing personal to suggest yet")).toBeVisible();
  });

  test("the page works in Arabic, right to left", async ({ page }, testInfo) => {
    await start(page, testInfo.project.name);
    await choose(page, true);
    await answer(page);
    await page.reload();
    await page.getByRole("button", { name: "العربية" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "مقترحات لك" })).toHaveCSS("direction", "rtl");
    await expect(page.getByRole("button", { name: "لا يهمّني كريم تجريبي" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await shot(page, `recommendations-ar-${testInfo.project.name}`);
  });
});

/** The state after a deployment without a release: run with a server started with QA_FEATURES=off and E2E_FEATURES=off. */
test("nothing personal is offered or accepted before the release", async ({ page, request }, testInfo) => {
  test.skip(released, "Needs a server with the features off");
  expect((await (await request.get(`${API_URL}/features`)).json()).data).toEqual({ skinRoutine: false, personalizedRecommendations: false });
  await signIn(page, phone(testInfo.project.name));
  await expect(page.getByRole("link", { name: /Skin Profile/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /My Skin Routine|Suggestions for you/ })).toHaveCount(0);
  await page.goto(PATH);
  await expect(page.getByText("This isn't available yet")).toBeVisible();
  await page.goto("/account/routine");
  await expect(page.getByText("Routines aren't available yet.")).toBeVisible();
  const product = (await (await request.get(`${API_URL}/catalog/products/synthetic-0`)).json()).data as { id: string };
  expect((await api(page, "POST", "/recommendations/events", { events: [{ type: "PRODUCT_VIEW", productId: product.id }] })).status).toBe(403);
  expect((await api(page, "POST", "/routines", {})).status).toBe(403);
});
