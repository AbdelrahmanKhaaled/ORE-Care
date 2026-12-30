import { expect, type Page } from "@playwright/test";

/** Password of every seeded customer. */
export const CUSTOMER_PASSWORD = "Customer@123456";

/** Fills and submits the sign-in form of the page that is open. The result is for the caller to check. */
export async function submitSignIn(page: Page, phone: string, password = CUSTOMER_PASSWORD) {
  const submit = page.getByRole("button", { name: "Sign in", exact: true });
  await expect(submit).toBeEnabled(); // Enabled once the form is hydrated; anything typed earlier could be lost.
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await submit.click();
}

/**
 * Signs in and waits for the page the customer is sent to. The address changes only after the session is stored, so
 * nothing else has to be waited for. "networkidle" is not used: background requests and the live connection make it
 * depend on timing instead of on what the customer sees.
 */
export async function signIn(page: Page, phone: string, next?: string) {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await submitSignIn(page, phone);
  await expect(page).toHaveURL((url) => url.pathname === (next ?? "/account"));
}
