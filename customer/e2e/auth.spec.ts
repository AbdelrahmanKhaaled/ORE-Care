import { expect, test, type Page } from "@playwright/test";

/**
 * Runs against the real backend with OTP_PROVIDER=mock (code 123456) and the seeded data:
 * customers +201000000011..30 with password Customer@123456 (+201000000030 is suspended),
 * super admin +201000000000.
 */
const MOCK_OTP = "123456";
const CUSTOMER_PASSWORD = "Customer@123456";
const REFRESH_COOKIE = "ore_customer_refresh";

function seededCustomerPhone(projectName: string) {
  // Each project signs in with its own customer so parallel runs never revoke each other's sessions.
  return projectName === "mobile" ? "01000000012" : "01000000011";
}

async function enterCode(page: Page, code: string) {
  const firstCell = page.getByLabel("Digit 1 of 6");
  await firstCell.click();
  await page.keyboard.type(code);
}

async function signIn(page: Page, phone: string, password = CUSTOMER_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test.describe("guest experience", () => {
  test("landing page renders the brand and sign-in actions", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("AI Beauty Assistant");
    await expect(page.getByRole("link", { name: "ORÈ CARE home" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Start Your Beauty Journey" }).first()).toBeVisible();
  });

  test("protected pages send guests to sign-in and keep the destination", async ({ page }) => {
    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
    await expect(page.getByRole("heading", { name: "Sign in to ORÈ CARE" })).toBeVisible();
  });

  test("invalid numbers are rejected before any request", async ({ page }) => {
    await signIn(page, "12345");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("valid Egypt mobile number");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("customer session", () => {
  test("signs in with phone and password, survives a reload and signs out", async ({ page, context }, testInfo) => {
    await signIn(page, seededCustomerPhone(testInfo.project.name));
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Hi/);

    const cookie = (await context.cookies()).find((item) => item.name === REFRESH_COOKIE);
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("Lax");

    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(storage).not.toMatch(/eyJ[\w-]+\.[\w-]+\./);
    expect(storage).not.toContain(CUSTOMER_PASSWORD);

    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Hi/);

    await page.goto("/login");
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);
    expect((await context.cookies()).some((item) => item.name === REFRESH_COOKIE)).toBe(false);

    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
  });

  test("a wrong password shows an error and keeps the customer signed out", async ({ page, context }, testInfo) => {
    await signIn(page, seededCustomerPhone(testInfo.project.name), "Wrong-2026");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Incorrect phone number or password");
    await expect(page).toHaveURL(/\/login$/);
    expect((await context.cookies()).some((item) => item.name === REFRESH_COOKIE)).toBe(false);
  });

  test("a suspended customer is told so after the right password", async ({ page, context }) => {
    await signIn(page, "01000000030");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("suspended");
    expect((await context.cookies()).some((item) => item.name === REFRESH_COOKIE)).toBe(false);
  });

  test("signs up with name, phone and password, verifies on WhatsApp, then signs in with the password", async ({ page }, testInfo) => {
    const suffix = String(Date.now()).slice(-7);
    const phone = `015${testInfo.project.name === "mobile" ? "1" : "2"}${suffix}`;
    const password = "Glow-2026";

    await page.goto("/signup");
    await page.getByLabel("Full name").fill("Playwright Tester");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/verify$/);
    await expect(page.getByText("Code sent on WhatsApp to")).toBeVisible();
    await expect(page.getByText("Resend in")).toBeVisible();
    await enterCode(page, MOCK_OTP);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Playwright");

    await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/signup");
    await page.getByLabel("Full name").fill("Playwright Tester");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("already registered");

    await signIn(page, phone, password);
    await expect(page).toHaveURL(/\/account$/);
  });

  test("resets a forgotten password with a WhatsApp code", async ({ page }, testInfo) => {
    // Resetting revokes every session of the account, so only one project uses this customer.
    test.skip(testInfo.project.name === "mobile", "Uses a single dedicated seeded customer");
    const phone = "01000000017";

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByRole("button", { name: "Send reset code" }).click();
    await expect(page).toHaveURL(/\/reset-password$/);
    await enterCode(page, MOCK_OTP);
    await page.getByLabel("New password").fill(CUSTOMER_PASSWORD);
    await page.getByRole("button", { name: "Reset password" }).click();
    await expect(page).toHaveURL(/\/account$/);

    await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
    await signIn(page, phone);
    await expect(page).toHaveURL(/\/account$/);
  });

  test("staff accounts cannot sign in to the store", async ({ page, context }) => {
    await signIn(page, "01000000000", process.env.E2E_ADMIN_PASSWORD ?? "Admin@123456");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Incorrect phone number or password");
    expect((await context.cookies()).some((item) => item.name === REFRESH_COOKIE)).toBe(false);
  });
});
