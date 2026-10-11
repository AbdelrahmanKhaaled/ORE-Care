import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Runs against the real backend, its built-in analyzer and seeded skin types, concerns, goals and products
 * (seeded password Customer@123456).
 * Test data: the customer's analyses and skin profile are deleted before and after each run.
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

test.describe.configure({ mode: "serial" });

function analysisCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share a profile.
  return projectName === "mobile" ? "01000000027" : "01000000026";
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
async function api<T = unknown>(page: Page, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ apiUrl, method, path, body }) => {
      const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
      const response = await fetch(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${session.data.accessToken}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = (await response.json().catch(() => ({}))) as { data?: unknown };
      return { status: response.status, data: json.data };
    },
    { apiUrl: API_URL, method, path, body },
  ) as Promise<{ status: number; data: T }>;
}

/** Removes every analysis first (so their answers can go too), then the skin profile. */
async function resetSkinData(page: Page) {
  const { status, data } = await api<{ items: { id: string }[] }>(page, "GET", "/skin-analysis?page=1&limit=50");
  expect(status, `GET /skin-analysis -> ${status}`).toBe(200);
  for (const { id } of data.items) {
    const deleted = await api(page, "DELETE", `/skin-analysis/${id}`);
    expect(deleted.status, `DELETE /skin-analysis/${id} -> ${deleted.status}`).toBe(200);
  }
  const profile = await api(page, "DELETE", "/skin-profile");
  expect([200, 404], `DELETE /skin-profile -> ${profile.status}`).toContain(profile.status);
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

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const METRIC_LABELS: Record<string, string> = {
  HYDRATION: "Hydration",
  BRIGHTNESS: "Brightness",
  PORES: "Pores",
  SENSITIVITY: "Sensitivity",
  TEXTURE: "Texture",
};

interface Analysis {
  id: string;
  status: string;
  result: {
    skinType: { name: string };
    concerns: { name: string }[];
    confidenceScore: number;
    metrics: { metric: string; score: number }[];
    headlineGoal: string | null;
    summary: string | null;
  } | null;
}

interface Recommendations {
  items: { product: { name: string }; score: number }[];
}

test.describe("AI skin analysis", () => {
  test("guests are sent to sign in and come back to their skin analysis", async ({ page }, testInfo) => {
    await page.goto("/account/skin-analysis");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fskin-analysis$/);
    await signIn(page, analysisCustomerPhone(testInfo.project.name), "/account/skin-analysis");
    await expect(page.getByRole("heading", { level: 1, name: "AI skin analysis" })).toBeVisible();
  });

  test("a customer without a profile is asked to build one, then runs a real analysis", async ({ page, request }, testInfo) => {
    test.setTimeout(120_000);
    const mobile = testInfo.project.name === "mobile";
    const [skinTypes, concerns, goals] = await Promise.all([options(request, "skin-types"), options(request, "concerns"), options(request, "goals")]);
    const skinType = skinTypes[1] ?? skinTypes[0]!;

    await signIn(page, analysisCustomerPhone(testInfo.project.name));
    await resetSkinData(page);
    // Collected after the reset, whose "no profile" 404 is expected.
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    try {
      // Opening from the account page, with no skin profile yet.
      await page.getByRole("link", { name: /AI skin analysis.*Your skin report/ }).click();
      await expect(page).toHaveURL(/\/account\/skin-analysis$/);
      await expect(page.getByRole("heading", { level: 2, name: "Your personal skin assistant" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Build your skin profile first" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Build my skin profile" })).toHaveAttribute("href", "/account/skin-profile");
      await expect(page.getByRole("button", { name: "Start skin analysis" })).toHaveCount(0);
      if (mobile) await expectNoHorizontalOverflow(page);

      // Saving a profile makes the analysis ready.
      const created = await api(page, "POST", "/skin-profile", {
        skinTypeId: skinType.id,
        concernIds: concerns.slice(0, 2).map((item) => item.id),
        beautyGoalIds: [goals[0]!.id],
        ageRange: "AGE_25_35",
        productPreference: "NATURAL",
      });
      expect(created.status, `POST /skin-profile -> ${created.status}`).toBe(201);
      await page.reload();
      const profileCard = page.getByRole("region", { name: "Your skin profile" });
      await expect(profileCard.getByText("Ready for analysis")).toBeVisible();
      await expect(profileCard.getByText(skinType.name)).toBeVisible();
      await expect(profileCard.getByText("25–35")).toBeVisible();
      if (mobile) await expectNoHorizontalOverflow(page);

      // Starting shows the analyzing state, then the real report.
      await page.getByRole("button", { name: "Start skin analysis" }).click();
      await expect(page.getByRole("heading", { name: /Analyzing your skin profile/ })).toBeVisible();
      await expect(page.getByRole("progressbar", { name: "Skin analysis progress" })).toBeVisible();
      if (mobile) await expectNoHorizontalOverflow(page);

      await expect(page).toHaveURL(/\/account\/skin-analysis\?id=[0-9a-f-]+$/, { timeout: 20_000 });
      const id = new URL(page.url()).searchParams.get("id")!;
      const analysis = (await api<Analysis>(page, "GET", `/skin-analysis/${id}`)).data;
      expect(analysis.status).toBe("COMPLETED");
      const result = analysis.result!;

      if (result.summary) await expect(page.getByRole("heading", { level: 2, name: result.summary })).toBeVisible();
      await expect(page.getByText(`${Math.round(result.confidenceScore * 100)}% confidence`)).toBeVisible();
      await expect(page.getByText(result.skinType.name, { exact: true }).first()).toBeVisible();
      if (result.headlineGoal) await expect(page.getByText(result.headlineGoal, { exact: true })).toBeVisible();

      const scores = page.getByRole("region", { name: "Skin scores" });
      await expect(scores.getByRole("listitem")).toHaveCount(result.metrics.length);
      for (const { metric, score } of result.metrics) {
        const row = scores.getByRole("listitem").filter({ hasText: METRIC_LABELS[metric]! });
        await expect(row).toContainText(`${score}/100`);
        await expect(row.getByText("Focus area")).toHaveCount(score < 60 ? 1 : 0);
      }
      const detected = page.getByRole("list", { name: "Detected concerns" });
      await expect(detected.getByRole("listitem")).toHaveCount(result.concerns.length);
      for (const concern of result.concerns) await expect(detected.getByText(concern.name)).toBeVisible();

      // Recommended products are the real catalog matches.
      const recommendations = (await api<Recommendations>(page, "GET", "/recommendations?page=1&limit=8")).data;
      await expect(page.getByRole("heading", { level: 3, name: "Recommended products" })).toBeVisible();
      if (recommendations.items.length > 0) {
        const grid = page.getByRole("list", { name: "Recommended products" });
        const cards = grid.locator(":scope > li");
        await expect(cards).toHaveCount(recommendations.items.length);
        const first = recommendations.items[0]!;
        await expect(cards.first()).toContainText(first.product.name);
        await expect(cards.first()).toContainText(`${first.score}% match`);
      } else {
        await expect(page.getByText("No products match your skin right now.")).toBeVisible();
      }
      if (mobile) await expectNoHorizontalOverflow(page);

      // The report survives a reload, and the analysis appears in history.
      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(page.getByRole("region", { name: "Skin scores" })).toBeVisible();
      const history = (await api<{ items: { id: string }[] }>(page, "GET", "/skin-analysis?page=1&limit=10")).data;
      expect(history.items.map((item) => item.id)).toEqual([id]);

      expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    } finally {
      await resetSkinData(page);
    }
  });
});
