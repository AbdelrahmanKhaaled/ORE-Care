import { expect, test, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded catalog (seeded password Customer@123456).
 * `cerave-foaming-facial-cleanser` is seeded with two in-stock sizes (236 ml and 473 ml).
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const PRODUCT_SLUG = "cerave-foaming-facial-cleanser";

// The tests share one customer's cart per project, so they run in order.
test.describe.configure({ mode: "serial" });

function cartCustomerPhone(projectName: string) {
  // Separate from the auth and product specs' customers so parallel runs never share a cart.
  return projectName === "mobile" ? "01000000016" : "01000000015";
}

async function signIn(page: Page, phone: string, next = "") {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Calls the cart API with the signed-in customer's token, exactly as the app does. */
async function cartApi(page: Page, method: "DELETE" | "POST", path: string, body?: unknown) {
  await page.evaluate(
    async ({ apiUrl, method, path, body }) => {
      const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
      const response = await fetch(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${session.data.accessToken}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`${method} ${path} failed with ${response.status}`);
    },
    { apiUrl: API_URL, method, path, body },
  );
}

/** Empties the cart, then adds the seeded cleanser's two sizes. */
async function seedCart(page: Page, request: Page["request"]) {
  await cartApi(page, "DELETE", "/cart/clear");
  const detail = (await (await request.get(`${API_URL}/catalog/products/${PRODUCT_SLUG}`)).json()) as {
    data: { variants: { id: string; sizeValue: number }[] };
  };
  const [small, large] = [...detail.data.variants].sort((a, b) => a.sizeValue - b.sizeValue);
  if (!small || !large) throw new Error("Seeded product needs two sizes");
  await cartApi(page, "POST", "/cart/items", { variantId: small.id, quantity: 1 });
  await cartApi(page, "POST", "/cart/items", { variantId: large.id, quantity: 1 });
}

const cartLink = (page: Page, count: number) =>
  page.getByRole("link", { name: `Cart, ${count} item${count === 1 ? "" : "s"}` }).first();
const line = (page: Page, size: string) =>
  page.getByRole("main").getByRole("article").filter({ hasText: size });

test.describe("cart", () => {
  test("guests are asked to sign in and come back to the cart", async ({ page }, testInfo) => {
    await page.goto("/cart");
    await expect(page).toHaveURL(/\/login\?next=%2Fcart$/);
    await signIn(page, cartCustomerPhone(testInfo.project.name), "/cart");
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("heading", { level: 1, name: "My cart" })).toBeAttached();
  });

  test("an empty cart invites the customer back to shopping", async ({ page }, testInfo) => {
    await signIn(page, cartCustomerPhone(testInfo.project.name));
    await expect(page).toHaveURL(/\/account$/);
    await cartApi(page, "DELETE", "/cart/clear");
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: "Your cart is waiting for beauty picks" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: "Explore products" })).toHaveAttribute("href", "/categories");
  });

  test("a customer updates quantities, removes and clears with live badges", async ({ page, request }, testInfo) => {
    await signIn(page, cartCustomerPhone(testInfo.project.name));
    await expect(page).toHaveURL(/\/account$/);
    await seedCart(page, request);

    await page.goto("/");
    await cartLink(page, 2).click();
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByRole("heading", { level: 1, name: "My cart" })).toBeVisible();

    const small = line(page, "236 ml");
    await expect(small.getByText("CeraVe", { exact: true })).toBeVisible();
    await small.getByRole("button", { name: /Increase quantity/ }).click();
    await expect(small.getByLabel(/Quantity of/)).toHaveValue("2");
    await expect(cartLink(page, 3)).toBeAttached();
    await expect(page.getByRole("region", { name: "Order summary" }).getByText("Subtotal (3 items)")).toBeVisible();

    await line(page, "473 ml").getByRole("button", { name: /^Remove / }).click();
    await expect(line(page, "473 ml")).toHaveCount(0);
    await expect(cartLink(page, 2)).toBeAttached();

    await page.getByRole("button", { name: "Clear cart" }).click();
    await page.getByRole("group", { name: /Remove all 1 item/ }).getByRole("button", { name: "Clear cart" }).click();
    await expect(page.getByRole("heading", { name: "Your cart is waiting for beauty picks" })).toBeVisible();
    await expect(cartLink(page, 0)).toBeAttached();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Your cart is waiting for beauty picks" })).toBeVisible();
  });

  test("proceed to checkout keeps the cart and opens checkout", async ({ page, request }, testInfo) => {
    await signIn(page, cartCustomerPhone(testInfo.project.name));
    await expect(page).toHaveURL(/\/account$/);
    await seedCart(page, request);
    await page.goto("/cart");

    await page.getByRole("region", { name: "Order summary" }).getByRole("button", { name: "Proceed to checkout" }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    // Let the session restore finish: it rotates the refresh cookie, and aborting it mid-flight drops the session.
    await page.waitForLoadState("networkidle");

    await page.goto("/cart");
    await expect(line(page, "236 ml")).toBeVisible();
    await expect(line(page, "473 ml")).toBeVisible();
    await cartApi(page, "DELETE", "/cart/clear");
  });
});
