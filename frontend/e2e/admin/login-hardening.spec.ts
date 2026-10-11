import { expect, test } from "@playwright/test";

import { SUPER_ADMIN, requireBackend } from "./support";

test.describe("Sign-in form hardening", () => {
  requireBackend();

  test("credentials never reach the URL, even when submitted before hydration", async ({ page }) => {
    const urls: string[] = [];
    page.on("request", (req) => urls.push(req.url()));
    // Delay the JS bundles so the server-rendered form is interactive before React hydrates.
    await page.route(/\/_next\/static\/chunks\/.*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      await route.continue();
    });

    await page.goto("/login", { waitUntil: "commit" });
    await page.locator("#email").fill(SUPER_ADMIN.email, { timeout: 10_000 });
    await page.locator("#current-password").fill(SUPER_ADMIN.password);
    await page.getByRole("button", { name: "Sign in" }).click({ force: true, noWaitAfter: true }).catch(() => undefined);
    await page.locator("#current-password").press("Enter", { noWaitAfter: true }).catch(() => undefined);
    await page.waitForTimeout(500);

    await page.unroute(/\/_next\/static\/chunks\/.*\.js$/);
    await page.waitForLoadState("networkidle");

    expect(page.url()).not.toContain("password");
    expect(urls.filter((url) => /[?&](password|email)=/.test(url))).toEqual([]);
  });
});
