import { expect, test, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded catalog (seeded password Customer@123456).
 * `cerave-foaming-facial-cleanser` is seeded with two in-stock sizes (236 ml and 473 ml).
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const PRODUCT_PATH = "/products/cerave-foaming-facial-cleanser";

function cartCustomerPhone(projectName: string) {
  // Separate from the auth spec's customers so parallel runs never share a cart.
  return projectName === "mobile" ? "01000000014" : "01000000013";
}

async function signIn(page: Page, phone: string) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
}

const sizeCard = (page: Page, size: string) => page.locator("label").filter({ hasText: size });

/** Starts every run from an empty cart so stock limits are never reached across runs. */
async function clearCart(page: Page) {
  await page.evaluate(async (apiUrl) => {
    const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
    await fetch(`${apiUrl}/cart/clear`, { method: "DELETE", headers: { Authorization: `Bearer ${session.data.accessToken}` } });
  }, API_URL);
}

test.describe("product details", () => {
  test("opens from a product card and shows real catalog data", async ({ page }) => {
    await page.goto("/categories/cleansers");
    const card = page.getByRole("link", { name: "CeraVe Foaming Facial Cleanser" });
    await card.click();
    await expect(page).toHaveURL(new RegExp(`${PRODUCT_PATH}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("CeraVe Foaming Facial Cleanser");
    await expect(page.getByRole("radio", { name: /236 ml/ })).toBeAttached();
    await expect(page.getByRole("radio", { name: /236 ml/ })).not.toBeChecked();
    await expect(page.getByRole("heading", { name: "You may also like" })).toBeVisible();
  });

  test("guests are asked to sign in before adding to the cart", async ({ page }) => {
    await page.goto(PRODUCT_PATH);
    await sizeCard(page, "236 ml").click();
    await page.getByRole("main").getByRole("button", { name: "Add to cart" }).first().click();
    await expect(page).toHaveURL(/\/login\?next=%2Fproducts%2Fcerave-foaming-facial-cleanser$/);
  });

  test("an unknown product shows the not-found state", async ({ page }) => {
    await page.goto("/products/this-product-does-not-exist");
    await expect(page.getByRole("heading", { name: "We couldn't find this product" })).toBeVisible();
  });

  test("a customer chooses a size and adds it to the cart", async ({ page }, testInfo) => {
    await signIn(page, cartCustomerPhone(testInfo.project.name));
    await clearCart(page);
    await page.goto(PRODUCT_PATH);

    const addButton = page.getByRole("main").getByRole("button", { name: "Add to cart" }).first();
    await addButton.click();
    await expect(page.getByText("Choose a size to continue")).toBeVisible();

    await sizeCard(page, "236 ml").click();
    await expect(page.getByRole("radio", { name: /236 ml/ })).toBeChecked();
    await page.getByRole("button", { name: "Increase quantity" }).click();
    await addButton.click();

    await expect(page.getByRole("main").getByText(/Added 2 × CeraVe Foaming Facial Cleanser \(236 ml\)/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Cart, 2 items" }).first()).toBeAttached();
  });
});
