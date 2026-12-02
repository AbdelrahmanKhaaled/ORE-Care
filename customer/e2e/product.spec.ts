import { expect, test, type Page } from "@playwright/test";

import { API_URL, displayName, inStockProducts, projectProduct } from "./support/catalog";

/**
 * Runs against the real backend (seeded password Customer@123456) and the catalog synced from INBUCO.
 * Products have no sizes to choose: the product page adds the product itself.
 */
const CUSTOMER_PASSWORD = "Customer@123456";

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

/** Starts every run from an empty cart so stock limits are never reached across runs. */
async function clearCart(page: Page) {
  await page.evaluate(async (apiUrl) => {
    const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
    await fetch(`${apiUrl}/cart/clear`, { method: "DELETE", headers: { Authorization: `Bearer ${session.data.accessToken}` } });
  }, API_URL);
}

test.describe("product details", () => {
  test("opens from a product card and shows real ERP catalog data without a size selector", async ({ page, request }) => {
    const [product] = await inStockProducts(request, 1);
    const name = displayName(product!);
    await page.goto(`/search?search=${encodeURIComponent(product!.sku ?? name)}`);
    await page.getByRole("link", { name, exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/products/${product!.slug}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(page.getByText("Currently out of stock")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "You may also like" })).toBeVisible();
  });

  test("guests are asked to sign in before adding to the cart", async ({ page, request }) => {
    const [product] = await inStockProducts(request, 1);
    await page.goto(`/products/${product!.slug}`);
    await page.getByRole("main").getByRole("button", { name: "Add to cart" }).first().click();
    await expect(page).toHaveURL(new RegExp(`/login\\?next=%2Fproducts%2F${product!.slug}$`));
  });

  test("an unknown product shows the not-found state", async ({ page }) => {
    await page.goto("/products/this-product-does-not-exist");
    await expect(page.getByRole("heading", { name: "We couldn't find this product" })).toBeVisible();
  });

  test("a customer adds the product and a quantity to the cart", async ({ page, request }, testInfo) => {
    const product = await projectProduct(request, testInfo.project.name, 2);
    await signIn(page, cartCustomerPhone(testInfo.project.name));
    await clearCart(page);
    await page.goto(`/products/${product.slug}`);

    await page.getByRole("button", { name: "Increase quantity" }).click();
    await page.getByRole("main").getByRole("button", { name: "Add to cart" }).first().click();

    await expect(page.getByRole("main").getByText(`Added 2 × ${displayName(product)}.`, { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: "Cart, 2 items" }).first()).toBeAttached();
  });
});
