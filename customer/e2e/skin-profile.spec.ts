import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded skin types, concerns and goals (seeded password Customer@123456).
 * Test data: the customer's skin profile is deleted before and after each run.
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

test.describe.configure({ mode: "serial" });

function skinCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share a profile.
  return projectName === "mobile" ? "01000000025" : "01000000024";
}

async function signIn(page: Page, phone: string, next?: string) {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(next ? new RegExp(`${next.replace(/\//g, "\\/")}$`) : /\/account$/);
  await page.waitForLoadState("networkidle");
}

/** Calls the API with the signed-in customer's token; resolves with the HTTP status and data. */
async function api<T = unknown>(page: Page, method: "GET" | "DELETE", path: string): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ apiUrl, method, path }) => {
      const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
      const response = await fetch(`${apiUrl}${path}`, { method, headers: { Authorization: `Bearer ${session.data.accessToken}` } });
      const json = (await response.json().catch(() => ({}))) as { data?: unknown };
      return { status: response.status, data: json.data };
    },
    { apiUrl: API_URL, method, path },
  ) as Promise<{ status: number; data: T }>;
}

async function deleteSkinProfile(page: Page) {
  const { status } = await api(page, "DELETE", "/skin-profile");
  expect([200, 404], `DELETE /skin-profile -> ${status}`).toContain(status);
}

interface Option {
  id: string;
  name: string;
}

async function options(request: APIRequestContext, path: string): Promise<Option[]> {
  const response = await request.get(`${API_URL}/skin-profile/${path}`);
  expect(response.ok(), `seeded ${path} must exist`).toBe(true);
  return ((await response.json()) as { data: Option[] }).data;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Picks an option the way a shopper does: by clicking its visible card or pill (the native input is visually hidden). */
async function choose(page: Page, role: "radio" | "checkbox", name: string | RegExp) {
  const input = page.getByRole(role, { name });
  await page.locator("label").filter({ has: input }).click();
  await expect(input).toBeChecked();
}

interface SavedProfile {
  exists: boolean;
  skinType: { id: string } | null;
  concerns: { id: string }[];
  goals: { id: string }[];
  questionnaire: { ageRange: string; productPreference: string } | null;
}

test.describe("skin profile", () => {
  test("guests are sent to sign in and come back to their skin profile", async ({ page }, testInfo) => {
    await page.goto("/account/skin-profile");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fskin-profile$/);
    await signIn(page, skinCustomerPhone(testInfo.project.name), "/account/skin-profile");
    await expect(page.getByRole("heading", { level: 1, name: "Skin profile" })).toBeVisible();
  });

  test("a customer builds, reloads and edits their skin profile", async ({ page, request }, testInfo) => {
    test.setTimeout(90_000);
    const [skinTypes, concerns, goals] = await Promise.all([options(request, "skin-types"), options(request, "concerns"), options(request, "goals")]);
    const skinType = skinTypes[0]!;
    const chosenConcerns = concerns.slice(0, 2);
    const goal = goals[0]!;
    const mobile = testInfo.project.name === "mobile";

    await signIn(page, skinCustomerPhone(testInfo.project.name));
    await deleteSkinProfile(page);

    try {
      // Opening from the account page.
      await page.getByRole("link", { name: /Skin profile/ }).click();
      await expect(page).toHaveURL(/\/account\/skin-profile$/);
      await expect(page.getByRole("heading", { name: "Tell us about your skin." })).toBeVisible();
      await page.getByRole("button", { name: "Build my skin profile" }).click();

      // Step 1: skin type, with validation.
      await expect(page.getByText("Step 1 of 3")).toBeVisible();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByRole("form").getByRole("alert")).toHaveText("Choose the skin type that describes you best");
      await choose(page, "radio", new RegExp(escapeRegExp(skinType.name)));
      if (mobile) {
        await expectNoHorizontalOverflow(page);
        await expect(page.getByRole("heading", { name: "Your answers" })).toBeHidden();
      } else {
        await expect(page.getByRole("complementary").getByText(skinType.name)).toBeVisible();
      }
      await page.getByRole("button", { name: "Continue" }).click();

      // Step 2: age range, product preference and a goal.
      await expect(page.getByRole("heading", { level: 2, name: "Your beauty goals" })).toBeVisible();
      await choose(page, "radio", "25–35");
      await choose(page, "radio", /Natural products/);
      await choose(page, "checkbox", goal.name);
      if (mobile) await expectNoHorizontalOverflow(page);
      await page.getByRole("button", { name: "Continue" }).click();

      // Step 3: concerns, then save.
      await expect(page.getByRole("heading", { level: 2, name: "What concerns you most?" })).toBeVisible();
      for (const concern of chosenConcerns) await choose(page, "checkbox", new RegExp(escapeRegExp(concern.name)));
      if (mobile) await expectNoHorizontalOverflow(page);
      await page.getByRole("button", { name: "Save skin profile" }).click();

      const summary = page.getByRole("heading", { level: 2, name: skinType.name });
      await expect(summary).toBeVisible();
      const saved = (await api<SavedProfile>(page, "GET", "/skin-profile")).data;
      expect(saved.skinType?.id).toBe(skinType.id);
      expect(saved.questionnaire).toMatchObject({ ageRange: "AGE_25_35", productPreference: "NATURAL" });
      expect(saved.goals.map((item) => item.id)).toEqual([goal.id]);
      expect(saved.concerns.map((item) => item.id).sort()).toEqual(chosenConcerns.map((item) => item.id).sort());

      // Persists across a reload.
      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(summary).toBeVisible();
      await expect(page.getByText("25–35")).toBeVisible();
      await expect(page.getByText("Natural products")).toBeVisible();
      await expect(page.getByRole("list", { name: "Your beauty goals" }).getByRole("listitem")).toHaveCount(1);
      await expect(page.getByRole("list", { name: "Your skin concerns" }).getByRole("listitem")).toHaveCount(2);
      if (mobile) await expectNoHorizontalOverflow(page);

      // Edit only the age range; the change survives a reload too.
      await page.getByRole("button", { name: "Edit about you" }).click();
      await expect(page.getByRole("radio", { name: "25–35" })).toBeChecked();
      await choose(page, "radio", "35+");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(summary).toBeVisible();
      await expect(page.getByText("35+")).toBeVisible();

      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(page.getByText("35+")).toBeVisible();
      const edited = (await api<SavedProfile>(page, "GET", "/skin-profile")).data;
      expect(edited.questionnaire?.ageRange).toBe("AGE_35_PLUS");
      expect(edited.goals.map((item) => item.id)).toEqual([goal.id]);
    } finally {
      await deleteSkinProfile(page);
    }
  });
});
