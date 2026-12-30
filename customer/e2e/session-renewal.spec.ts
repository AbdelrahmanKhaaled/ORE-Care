import { expect, test } from "@playwright/test";

import { signIn } from "./support/session";

/**
 * Leaving a page while it renews the session must not sign the customer out. Every page load renews the session, so
 * going on as soon as the renewal has been sent leaves it unanswered. Nothing is intercepted: the browser, the
 * storefront and the API behave as they do for a customer.
 */
test("leaving pages during a session renewal keeps the customer signed in", async ({ page }, testInfo) => {
  await signIn(page, testInfo.project.name === "mobile" ? "01000000012" : "01000000011");

  for (const path of ["/account", "/products", "/account", "/products", "/account", "/products"]) {
    const renewal = page.waitForRequest((request) => request.url().endsWith("/api/auth/session"));
    const left = page.goto(path, { waitUntil: "commit" }).catch(() => undefined);
    await renewal;
    await left;
  }

  await page.goto("/account");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Hi/);
  await expect(page).toHaveURL(/\/account$/);

  // Signing out still ends the session for good.
  await page.evaluate(() => fetch("/api/auth/logout", { method: "POST" }));
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
});
