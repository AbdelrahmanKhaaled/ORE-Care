import { expect, type Page } from "@playwright/test";

export { signIn } from "./support/session";

/** Shared by the skin specs. They run against the real backend with its seeded customers (password Customer@123456). */
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

/** Calls the API with the signed-in customer's token; resolves with the HTTP status and data. */
export async function api<T = unknown>(page: Page, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<{ status: number; data: T }> {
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

export async function deleteSkinData(page: Page) {
  expect((await api(page, "DELETE", "/skin-profile/data")).status).toBe(200);
}

export interface Details {
  exists: boolean;
  version: number;
  completion: { status: string };
  answers: {
    skinType: string | null;
    concerns: string[] | null;
    allergies: { selection: string[]; ingredients: { nameEn: string }[] } | null;
    currentRoutine: string | null;
    budget: { amount: number } | null;
  } | null;
}
export const details = async (page: Page) => (await api<Details>(page, "GET", "/skin-profile/details")).data;

/** Clicks the visible card of a choice; the native input is visually hidden. */
export async function choose(page: Page, role: "radio" | "checkbox", name: string | RegExp, question?: string) {
  const scope = question ? page.getByRole("group", { name: question }) : page;
  const input = scope.getByRole(role, { name, exact: true });
  await scope.locator("label").filter({ has: page.getByRole(role, { name, exact: true }) }).click();
  await expect(input).toBeChecked();
}

export async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}
