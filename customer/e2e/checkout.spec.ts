import { expect, test, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded data (seeded password Customer@123456).
 * Cairo / Nasr City is a seeded deliverable area; the cleanser is seeded in stock.
 * Each run places a real cash-on-delivery order, which reserves one unit of stock.
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const PRODUCT_SLUG = "cerave-foaming-facial-cleanser";

test.describe.configure({ mode: "serial" });

function checkoutCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share a cart or addresses.
  return projectName === "mobile" ? "01000000019" : "01000000018";
}

async function signIn(page: Page, phone: string, next = "") {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Calls the API with the signed-in customer's token, exactly as the app does. */
async function api<T = unknown>(page: Page, method: "GET" | "DELETE" | "POST", path: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ({ apiUrl, method, path, body }) => {
      const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
      const response = await fetch(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${session.data.accessToken}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!response.ok) throw new Error(`${method} ${path} failed with ${response.status}`);
      const json = (await response.json().catch(() => ({}))) as { data?: unknown };
      return json.data;
    },
    { apiUrl: API_URL, method, path, body },
  ) as Promise<T>;
}

async function resetCustomer(page: Page, request: Page["request"]) {
  const addresses = await api<{ id: string }[]>(page, "GET", "/users/addresses");
  for (const address of addresses) await api(page, "DELETE", `/users/addresses/${address.id}`);

  await api(page, "DELETE", "/cart/clear");
  const detail = (await (await request.get(`${API_URL}/catalog/products/${PRODUCT_SLUG}`)).json()) as {
    data: { variants: { id: string; sizeValue: number }[] };
  };
  const [small] = [...detail.data.variants].sort((a, b) => a.sizeValue - b.sizeValue);
  if (!small) throw new Error("Seeded product needs a size");
  await api(page, "POST", "/cart/items", { variantId: small.id, quantity: 1 });
}

const cartLink = (page: Page, count: number) =>
  page.getByRole("link", { name: `Cart, ${count} item${count === 1 ? "" : "s"}` }).first();
const summary = (page: Page) => page.getByRole("region", { name: "Order summary" });

test.describe("checkout", () => {
  test("guests are asked to sign in and come back to checkout", async ({ page }, testInfo) => {
    await page.goto("/checkout");
    await expect(page).toHaveURL(/\/login\?next=%2Fcheckout$/);
    await signIn(page, checkoutCustomerPhone(testInfo.project.name), "/checkout");
    await expect(page).toHaveURL(/\/checkout$/);
    await page.waitForLoadState("networkidle");
  });

  test("a customer adds an address, reviews the backend total and places a cash order", async ({ page, request }, testInfo) => {
    await signIn(page, checkoutCustomerPhone(testInfo.project.name));
    await expect(page).toHaveURL(/\/account$/);
    await page.waitForLoadState("networkidle");
    await resetCustomer(page, request);

    await page.goto("/cart");
    await expect(cartLink(page, 1)).toBeAttached();
    await summary(page).getByRole("button", { name: "Proceed to checkout" }).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await expect(page.getByRole("heading", { level: 1, name: "Delivery address" })).toBeVisible();

    // Address step: no saved addresses yet, so create one through the form.
    await expect(page.getByText("No saved addresses yet")).toBeVisible();
    await page.getByRole("button", { name: "Add new address" }).click();
    const form = page.getByRole("form", { name: "Add a new address" });
    await form.getByRole("button", { name: "Save address" }).click();
    await expect(form.getByText("Enter the street (at least 2 characters)")).toBeVisible();

    await form.getByLabel("Recipient name").fill("Checkout Tester");
    await form.getByLabel("City").selectOption({ label: "Cairo" });
    await form.getByLabel("Area").selectOption({ label: "Nasr City" });
    await form.getByLabel("Street address").fill("Abbas El Akkad");
    await form.getByLabel("Building").fill("15");
    await form.getByLabel("Landmark (optional)").fill("Near the pharmacy");
    await form.getByRole("button", { name: "Save address" }).click();

    const home = page.getByRole("radio", { name: /^Home/ });
    await expect(home).toBeChecked();
    await expect(page.getByText("Nasr City, Cairo")).toBeVisible();

    // Review step: every number comes from POST /orders/preview.
    await summary(page).getByRole("button", { name: /Continue/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Review your order" })).toBeVisible();
    const main = page.getByRole("main");
    await expect(main.getByText("CeraVe", { exact: true })).toBeVisible();
    await expect(main.getByText("Qty: 1")).toBeVisible();
    await expect(main.getByText("Abbas El Akkad, Building 15")).toBeVisible();
    await expect(main.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    const total = (await summary(page).getByTestId("checkout-total").textContent())?.trim();
    expect(total).toMatch(/SAR$/);

    await main.getByLabel("Delivery notes (optional)").fill("Please call on arrival");
    await summary(page).getByRole("button", { name: /Place order/ }).click();

    // Success page.
    await expect(page).toHaveURL(/\/checkout\/success\/[0-9a-f-]+$/);
    await expect(page.getByRole("heading", { level: 1, name: "Order placed successfully!" })).toBeVisible();
    await expect(page.getByTestId("order-number")).toHaveText(/^#\S+/);
    await expect(page.getByText("Cash on delivery")).toBeVisible();
    await expect(page.getByText(total ?? "")).toBeVisible();
    await expect(cartLink(page, 0)).toBeAttached();

    await page.getByRole("button", { name: /View order/ }).click();
    const details = page.getByRole("region", { name: "Order details" });
    await expect(details.getByText(/CeraVe · .* · Qty 1/)).toBeVisible();
    await expect(details.getByText("Notes: Please call on arrival")).toBeVisible();
    await expect(page.getByRole("link", { name: "Continue shopping" })).toHaveAttribute("href", "/categories");

    // The ordered lines left the cart on the server too.
    await page.waitForLoadState("networkidle");
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
  });
});
