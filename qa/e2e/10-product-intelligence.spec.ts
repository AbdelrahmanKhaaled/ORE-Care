import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { ADMIN, API, EDITOR_CREDS, adminLogin, api, asAdmin, call, products } from "./helpers";

/**
 * Phase 01 in a real browser against the isolated QA API and MySQL, in English and Arabic. Every ingredient, rule and text
 * here is synthetic and says nothing about real products. Needs a freshly migrated, empty QA database.
 * Set PI_SHOTS to a folder to keep screenshots.
 */
test.describe.configure({ mode: "serial" });

const BASE = "/admin/product-intelligence";
let serum = "";
let cleanser = "";

async function editorToken() {
  const res = await (await api()).post(`${API}/auth/admin/login`, { data: EDITOR_CREDS });
  return (await res.json()).data.tokens.accessToken as string;
}
const intelligenceOf = async (id: string) => (await asAdmin("get", `${BASE}/products/${id}`)).data;

async function shoot(page: Page, name: string) {
  if (process.env.PI_SHOTS) await page.screenshot({ path: path.join(process.env.PI_SHOTS, `${name}.png`), fullPage: true });
}
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
async function openIntelligence(page: Page, id: string, tab = "Product Intelligence"): Promise<Locator> {
  await page.goto(`${ADMIN}/products/${id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("tab", { name: tab }).click();
  const form = page.getByRole("form", { name: tab });
  await expect(form).toBeVisible();
  return form;
}
const region = (scope: Page | Locator, name: string) => scope.getByRole("region", { name, exact: true });

test.beforeAll(async () => {
  ({ serum, cleanser } = await products());
});

test("p1. an editor fills the shared lists; a new rule stays a draft", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  await page.goto(`${ADMIN}/skin-intelligence/library`);
  await expect(page.getByRole("heading", { level: 1, name: "Product intelligence" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Oily/ }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Skin concerns" }).click();
  await expect(page.getByRole("row", { name: /Wrinkles/ })).toContainText("Premature Aging");

  await page.getByRole("tab", { name: "Ingredients", exact: true }).click();
  await expect(page.getByText("Nothing here yet")).toBeVisible();
  for (const [name, arabic, allergen] of [["QA Synthetic A", "مكوّن اختبار أ", false], ["QA Synthetic B", "مكوّن اختبار ب", false], ["QA Allergen Sample", "مسبب حساسية للاختبار", true]] as const) {
    await page.getByRole("button", { name: "Add ingredient" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("English name").fill(name);
    await dialog.getByLabel("Arabic name").fill(arabic);
    if (allergen) await dialog.getByRole("switch", { name: "Known allergen" }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("cell", { name: new RegExp(name) }).first()).toBeVisible();
  }
  // The same name in another spelling is refused, and the dialog keeps what was typed.
  await page.getByRole("button", { name: "Add ingredient" }).click();
  await page.getByRole("dialog").getByLabel("English name").fill("  qa  synthetic a ");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog").getByRole("alert").first()).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("tab", { name: "Compatibility rules" }).click();
  await page.getByRole("button", { name: "Add rule" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["QA Synthetic A", "QA Synthetic B"]) {
    await dialog.getByRole("searchbox").first().fill(name);
    await dialog.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  }
  await dialog.getByRole("combobox", { name: "Effect", exact: true }).selectOption("BLOCK");
  await dialog.getByLabel("English reason").fill("Synthetic test rule");
  await dialog.getByLabel("Arabic reason").fill("قاعدة اختبار");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole("row", { name: /Synthetic test rule/ });
  await expect(row).toContainText("Draft");
  await expect(row.getByRole("button", { name: /Approve/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Templates" }).click();
  await page.getByRole("button", { name: "Add template" }).click();
  await page.getByRole("dialog").getByLabel("Template name").fill("QA body template");
  await page.getByRole("dialog").getByRole("combobox", { name: "Add a field", exact: true }).selectOption("careClass");
  await page.getByRole("dialog").getByRole("combobox", { name: "Classification", exact: true }).selectOption("BODY_CARE");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("cell", { name: "QA body template", exact: true })).toBeVisible();
  await shoot(page, "library-en");
});

test("p2. an editor completes a product and submits it, but cannot approve it", async ({ page }) => {
  await adminLogin(page, EDITOR_CREDS);
  const form = await openIntelligence(page, serum);
  await form.getByRole("combobox", { name: "Classification", exact: true }).selectOption("FACE_SKINCARE");

  const suitability = region(form, "Skin Suitability");
  await suitability.getByRole("button", { name: "Oily Skin", exact: true }).click();
  await suitability.getByRole("button", { name: "Acne & Blemishes", exact: true }).click();
  await suitability.getByRole("combobox", { name: "Sensitive skin", exact: true }).selectOption("SUITABLE");

  const ingredients = region(form, "Ingredients and Allergens");
  for (const name of ["QA Synthetic A", "QA Allergen Sample"]) {
    await ingredients.getByRole("searchbox", { name: /Search ingredients/ }).fill(name);
    await ingredients.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  }
  await expect(ingredients.getByRole("combobox", { name: "Ingredient list status", exact: true })).toHaveValue("PARTIAL");
  await ingredients.getByRole("combobox", { name: "Ingredient list status", exact: true }).selectOption("COMPLETE");
  await ingredients.getByRole("combobox", { name: "Allergen statement", exact: true }).selectOption("NONE_DECLARED");

  const routine = region(form, "Routine Configuration");
  await routine.getByRole("combobox", { name: "Routine step", exact: true }).selectOption({ label: "Serum" });
  await expect(routine.getByRole("combobox", { name: "Morning use", exact: true })).not.toHaveValue("");
  await routine.getByRole("combobox", { name: "How often", exact: true }).selectOption("WEEKLY_LIMIT");
  await routine.getByLabel("English instructions").fill("Synthetic instructions for testing.");
  await routine.getByLabel("Arabic instructions").fill("تعليمات اختبار فقط.");
  await region(form, "Warnings and Restrictions").getByRole("combobox", { name: "Restrictions", exact: true }).selectOption("NONE");
  await region(form, "Recommendation Settings").getByRole("switch", { name: "Can be used in routines" }).click();

  // Two contradictions are explained next to their fields; nothing is sent.
  await page.getByRole("button", { name: "Save changes" }).last().click();
  await expect(form.getByText("Enter how many times a week the product may be used")).toBeVisible();
  await expect(form.getByText("The ingredient list contains a known allergen")).toBeVisible();
  expect((await intelligenceOf(serum)).review.version).toBe(0);

  await routine.getByLabel("Maximum uses per week").fill("3");
  await ingredients.getByRole("searchbox", { name: /Search known allergens/ }).fill("Allergen");
  await ingredients.getByRole("button", { name: /^QA Allergen Sample/ }).click();
  await expect(ingredients.getByRole("combobox", { name: "Allergen statement", exact: true })).toHaveValue("DECLARED");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByText("You have unsaved changes")).toBeHidden();
  await expect(page.getByText("100% complete").first()).toBeVisible();

  await page.getByRole("button", { name: "Submit for review" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("Pending review", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await shoot(page, "product-pending-en");

  // The API refuses as well, so hiding the button is not the protection.
  const { review, eligibility } = await intelligenceOf(serum);
  expect(eligibility.routine).toMatchObject({ eligible: false, reasons: ["NOT_APPROVED"] });
  const refused = await call("post", `${BASE}/products/${serum}/approve`, await editorToken(), { expectedVersion: review.version });
  expect(refused.status).toBe(403);
});

test("p3. a super admin approves it and the list shows it as eligible", async ({ page }) => {
  await adminLogin(page);
  await openIntelligence(page, serum);
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Approve product intelligence" });
  await expect(dialog).toContainText("does not certify the product medically");
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();

  await page.goto(`${ADMIN}/products`);
  const filters = page.getByRole("group", { name: "Product intelligence filters" });
  await filters.getByRole("combobox", { name: "Routine", exact: true }).selectOption("ELIGIBLE");
  await expect(page.getByRole("link", { name: /Gentle Cleanser/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Hydrating Serum/ })).toContainText("Routine: Eligible");
  await noHorizontalOverflow(page);
  await shoot(page, "list-en");
});

test("p4. in Arabic the tab is right-to-left and a safety edit withdraws the approval", async ({ page }) => {
  await adminLogin(page);
  await openIntelligence(page, serum);
  await page.getByRole("button", { name: "العربية" }).click();
  const form = page.getByRole("form", { name: "ذكاء المنتج" });
  await expect(form).toBeVisible();
  expect(await form.evaluate((node) => getComputedStyle(node).direction)).toBe("rtl");
  // Right-to-left layout: the review column is on the left of the form.
  const [formBox, panelBox] = [await form.boundingBox(), await page.getByRole("heading", { name: "المراجعة والاعتماد" }).boundingBox()];
  expect(panelBox!.x).toBeLessThan(formBox!.x);
  await noHorizontalOverflow(page);
  await expect(form.getByRole("list", { name: "مكونات هذا المنتج" })).toContainText("مكوّن اختبار أ");

  await form.getByRole("spinbutton", { name: "الأولوية", exact: true }).fill("5");
  await expect(form.getByText(/سيؤدي الحفظ إلى سحب الاعتماد/)).toBeHidden();
  await form.getByRole("combobox", { name: "البشرة الحساسة", exact: true }).selectOption("NOT_SUITABLE");
  await expect(form.getByText(/سيؤدي الحفظ إلى سحب الاعتماد/)).toBeVisible();
  await shoot(page, "product-withdraw-ar");
  await form.getByRole("button", { name: "حفظ التغييرات" }).click();
  await expect(page.getByText("مسودة", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "السجل" }).click();
  await expect(page.getByRole("list", { name: "السجل" })).toContainText("سُحب الاعتماد");
  // The choice of language is remembered.
  await page.reload();
  await expect(page.getByRole("tab", { name: "ذكاء المنتج" })).toBeVisible();
});

test("p5. two admins: the second save is refused and nothing is overwritten", async ({ page }) => {
  await adminLogin(page);
  const form = await openIntelligence(page, serum);
  await form.getByRole("spinbutton", { name: "Priority", exact: true }).fill("50");
  const { review } = await intelligenceOf(serum);
  expect((await asAdmin("patch", `${BASE}/products/${serum}`, { expectedVersion: review.version, changes: { adminPriority: 11 } })).status).toBe(200);
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByText(/Someone else changed this/)).toBeVisible();
  expect((await intelligenceOf(serum)).intelligence.adminPriority).toBe(11);
  await form.getByRole("button", { name: "Reload latest version" }).click();
  await expect(form.getByRole("spinbutton", { name: "Priority", exact: true })).toHaveValue("11");
});

test("p6. bulk edit in Arabic: template, preview, confirmation, result", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${ADMIN}/products`);
  await page.getByRole("button", { name: "العربية" }).click();
  await page.getByRole("checkbox", { name: "تحديد كل منتجات هذه الصفحة" }).check();
  await page.getByRole("button", { name: "تعديل جماعي لذكاء المنتج" }).click();
  const dialog = page.getByRole("dialog", { name: "تعديل جماعي لذكاء المنتج" });
  expect(await dialog.evaluate((node) => getComputedStyle(node).direction)).toBe("rtl");
  await dialog.getByText("تطبيق قالب", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "القالب", exact: true }).selectOption({ label: "QA body template" });
  await dialog.getByRole("button", { name: "معاينة" }).click();
  // Fill-only mode: the serum already has a classification, so only the cleanser would change.
  await expect(dialog.getByRole("list", { name: "معاينة" })).toContainText("عناية بالجسم");
  await shoot(page, "bulk-preview-ar");
  expect((await intelligenceOf(cleanser)).intelligence.careClass).toBe("UNCLASSIFIED");
  const apply = dialog.getByRole("button", { name: "تطبيق على 1 منتج" });
  await expect(apply).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /راجعت المعاينة/ }).check();
  await apply.click();
  await expect(dialog.getByRole("status")).toContainText("تم تحديث 1");
  await dialog.getByRole("button", { name: "تم", exact: true }).click();
  expect((await intelligenceOf(cleanser)).intelligence.careClass).toBe("BODY_CARE");
  expect((await intelligenceOf(serum)).intelligence.careClass).toBe("FACE_SKINCARE");
});

test("p7. an approved rule blocks a complementary link and shows on the product", async ({ page }) => {
  const b = (await asAdmin("get", `${BASE}/ingredients?search=QA%20Synthetic%20B`)).data.items[0].id;
  const { review } = await intelligenceOf(cleanser);
  const changes = { ingredientsDeclaration: "PARTIAL", ingredients: [{ ingredientId: b, isKey: false }] };
  expect((await asAdmin("patch", `${BASE}/products/${cleanser}`, { expectedVersion: review.version, changes })).status).toBe(200);

  await adminLogin(page);
  await page.goto(`${ADMIN}/skin-intelligence/library`);
  await page.getByRole("tab", { name: "Compatibility rules" }).click();
  await page.getByRole("button", { name: /^Approve/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("row", { name: /Synthetic test rule/ })).toContainText("Approved");

  const form = await openIntelligence(page, serum);
  await expect(region(form, "Product Compatibility")).toContainText("Synthetic test rule");
  const link = async (section: string) => {
    await region(form, section).getByRole("searchbox").fill("Gentle");
    await region(form, section).getByRole("button", { name: /Gentle Cleanser/ }).click();
    await form.getByRole("button", { name: "Save changes" }).click();
  };
  await link("Complementary Products");
  await expect(form.getByText("An approved rule blocks these products from being used together")).toBeVisible();
  await form.getByRole("button", { name: "Discard" }).click();
  await link("Similar Products");
  await expect(form.getByText("You have unsaved changes")).toBeHidden();
  await expect(region(form, "Similar Products")).toContainText("Do not combine");
  expect((await intelligenceOf(cleanser)).relations.similar).toHaveLength(1);
});

test("p8. the catalogue form still works and the storefront never sees review data", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${ADMIN}/products/${serum}`, { waitUntil: "domcontentloaded" });
  const form = page.getByRole("form", { name: "Local product details" });
  await form.getByLabel("Key ingredient").fill("QA text");
  const saved = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith(`/admin/products/${serum}`));
  await form.getByRole("button", { name: "Save changes" }).click();
  expect((await saved).status()).toBe(200);
  await expect(form.getByRole("button", { name: "Save changes" })).toBeDisabled();
  const admin = (await asAdmin("get", `/admin/products/${serum}`)).data;
  expect(admin.keyIngredient).toBe("QA text");
  expect(admin.skinTypes).toHaveLength(1); // not touched by the form that no longer edits it

  const publicProduct = await call("get", `/catalog/products/${admin.slug}`, null);
  expect(publicProduct.status).toBe(200);
  expect(JSON.stringify(publicProduct.data)).not.toMatch(/intelligence|reviewStatus|reviewNote|adminPriority|approved|careClass|restriction/i);
  expect((await call("get", `${BASE}/products/${serum}`, null)).status).toBe(401);
});
