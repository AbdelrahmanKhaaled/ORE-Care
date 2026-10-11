import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded data (seeded password Customer@123456).
 * The lifecycle test signs in as the seeded dev super admin to move the order along, exactly as
 * the admin dashboard would (override with E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD).
 * Test data: addresses and cart are emptied afterwards, the first order ends cancelled (its stock
 * reservation is released) and the delivered order's sold unit is returned to stock.
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "admin@orecare.com";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "Admin@123456";
const PRODUCT_SLUG = "cerave-foaming-facial-cleanser";

test.describe.configure({ mode: "serial" });

function ordersCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share a cart, addresses or orders.
  return projectName === "mobile" ? "01000000021" : "01000000020";
}

async function signIn(page: Page, phone: string) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.waitForLoadState("networkidle");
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

/** Each project orders its own size: concurrent confirms on one variant's stock can conflict (409). */
async function projectVariantId(request: APIRequestContext, projectName: string) {
  const detail = (await (await request.get(`${API_URL}/catalog/products/${PRODUCT_SLUG}`)).json()) as {
    data: { variants: { id: string; sizeValue: number }[] };
  };
  const sizes = [...detail.data.variants].sort((a, b) => a.sizeValue - b.sizeValue);
  const variant = projectName === "mobile" ? (sizes[1] ?? sizes[0]) : sizes[0];
  if (!variant) throw new Error("Seeded product needs a size");
  return variant.id;
}

async function clearCustomer(page: Page) {
  const addresses = await api<{ id: string }[]>(page, "GET", "/users/addresses");
  for (const address of addresses) await api(page, "DELETE", `/users/addresses/${address.id}`);
  await api(page, "DELETE", "/cart/clear");
}

/** One cleanser in the cart and a Nasr City address, ready to check out. */
async function prepareCheckout(page: Page, variantId: string) {
  await clearCustomer(page);
  await api(page, "POST", "/cart/items", { variantId, quantity: 1 });
  const cities = await api<{ name: string; areas: { id: string; name: string }[] }[]>(page, "GET", "/users/delivery-areas");
  const area = cities.find((city) => city.name === "Cairo")?.areas.find((item) => item.name === "Nasr City");
  if (!area) throw new Error("Seed needs Cairo / Nasr City");
  const address = await api<{ id: string }>(page, "POST", "/users/addresses", {
    areaId: area.id,
    label: "Home",
    recipientName: "Orders Tester",
    recipientPhone: "+201000000020",
    street: "Abbas El Akkad",
    building: "15",
    floor: null,
    apartment: null,
    landmark: null,
    isDefault: true,
  });
  return address.id;
}

async function adminToken(request: APIRequestContext) {
  const response = await request.post(`${API_URL}/auth/admin/login`, { data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  expect(response.ok(), "the seeded dev admin must be able to sign in").toBe(true);
  return ((await response.json()) as { data: { tokens: { accessToken: string } } }).data.tokens.accessToken;
}

async function admin(request: APIRequestContext, token: string, path: string, data: unknown) {
  const response = await request.patch(`${API_URL}${path}`, { data, headers: { Authorization: `Bearer ${token}` } });
  expect(response.ok(), `PATCH ${path} -> ${response.status()}`).toBe(true);
}

async function reload(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.reload();
}

const progress = (page: Page) => page.getByRole("list", { name: "Order progress" });
const currentStep = (page: Page) => progress(page).locator('[aria-current="step"]');

test.describe("orders", () => {
  test("guests are asked to sign in before opening orders", async ({ page }) => {
    await page.goto("/orders/some-order");
    await expect(page).toHaveURL(/\/login\?next=%2Forders%2Fsome-order$/);
    await page.goto("/orders?tab=past");
    await expect(page).toHaveURL(/\/login\?next=%2Forders%3Ftab%3Dpast$/);
  });

  test("checkout, track the new order, find it in current orders and cancel it", async ({ page, request }, testInfo) => {
    await signIn(page, ordersCustomerPhone(testInfo.project.name));
    const variantId = await projectVariantId(request, testInfo.project.name);
    await prepareCheckout(page, variantId);

    try {
      await page.goto("/checkout");
      await expect(page.getByRole("radio", { name: /^Home/ })).toBeChecked();
      const summary = page.getByRole("region", { name: "Order summary" });
      await summary.getByRole("button", { name: /Continue/ }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Review your order" })).toBeVisible();
      const total = (await summary.getByTestId("checkout-total").textContent())?.trim() ?? "";
      await page.getByRole("main").getByLabel("Delivery notes (optional)").fill("Ring twice");
      await summary.getByRole("button", { name: /Place order/ }).click();

      await expect(page.getByRole("heading", { level: 1, name: "Order placed successfully!" })).toBeVisible();
      const orderNumber = ((await page.getByTestId("order-number").textContent()) ?? "").trim();
      expect(orderNumber).toMatch(/^#\S+/);
      await page.getByRole("main").getByRole("link", { name: "Track order" }).click();

      // Details: the backend's real status, totals and history.
      await expect(page).toHaveURL(/\/orders\/[0-9a-f-]+$/);
      const orderUrl = page.url();
      await expect(page.getByRole("heading", { level: 1, name: `Order ${orderNumber}` })).toBeVisible();
      await expect(page.getByText("We've received your order")).toBeVisible();
      await expect(currentStep(page)).toContainText("Pending");
      await expect(progress(page).getByRole("listitem")).toHaveCount(5);
      await expect(page.getByTestId("order-total")).toHaveText(total);
      await expect(page.getByTestId("payment-status")).toHaveText("Due on delivery");
      await expect(page.getByText("Ring twice")).toBeVisible();
      await expect(page.getByRole("list", { name: "Status history" }).getByRole("listitem")).toHaveCount(1);

      // List: the order is under Current orders with its thumbnail.
      await page.getByRole("link", { name: "My orders" }).first().click();
      await expect(page).toHaveURL(/\/orders$/);
      const card = page.getByRole("article", { name: orderNumber });
      await expect(card).toBeVisible();
      await expect(card.getByText("Pending")).toBeVisible();
      await expect(card.getByText(total)).toBeVisible();
      await expect(card.getByRole("list", { name: "Products in this order" }).getByRole("listitem")).toHaveCount(1);
      await card.getByRole("link", { name: `Track order ${orderNumber}` }).click();
      await expect(page).toHaveURL(orderUrl);

      // Cancel: allowed by the backend while pending.
      await page.getByRole("button", { name: "Cancel order" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Cancel this order?" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Keep order" }).click();
      await expect(dialog).toBeHidden();
      await page.getByRole("button", { name: "Cancel order" }).click();
      await dialog.getByRole("button", { name: "Yes, cancel order" }).click();
      await expect(dialog).toBeHidden();
      const cancellation = page.getByRole("region", { name: "Cancellation details" });
      await expect(cancellation).toBeVisible();
      await expect(cancellation.getByText("Reason: Cancelled by customer")).toBeVisible();
      await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);

      // The cancelled order moved from Current to Previous.
      await page.goto("/orders");
      await expect(page.getByRole("tab", { name: "Current orders" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tabpanel")).not.toHaveAttribute("aria-busy", "true");
      await expect(page.getByRole("article", { name: orderNumber })).toHaveCount(0);
      await page.getByRole("tab", { name: "Previous orders" }).click();
      await expect(page).toHaveURL(/\/orders\?tab=past$/);
      const past = page.getByRole("article", { name: orderNumber });
      await expect(past.getByText("Cancelled")).toBeVisible();
      await expect(past.getByRole("link", { name: `View order ${orderNumber}` })).toBeVisible();
    } finally {
      await clearCustomer(page);
    }
  });

  test("an order moves through the real lifecycle, then the customer rates it", async ({ page, request }, testInfo) => {
    await signIn(page, ordersCustomerPhone(testInfo.project.name));
    const variantId = await projectVariantId(request, testInfo.project.name);
    const addressId = await prepareCheckout(page, variantId);
    const token = await adminToken(request);
    let delivered = false;

    try {
      const order = await api<{ id: string; orderNumber: string }>(page, "POST", "/orders", { addressId });
      await admin(request, token, `/orders/${order.id}/confirm`, {});
      await page.goto(`/orders/${order.id}`);
      await expect(currentStep(page)).toContainText("Confirmed");
      await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);

      await admin(request, token, `/orders/${order.id}/status`, { status: "PREPARING" });
      await admin(request, token, `/orders/${order.id}/status`, { status: "OUT_FOR_DELIVERY", note: "Courier on the way" });
      await reload(page);
      await expect(page.getByText("Your order is on the way")).toBeVisible();
      await expect(currentStep(page)).toContainText("Out for delivery");
      await expect(page.getByText("Courier on the way")).toBeVisible();
      await expect(page.getByRole("list", { name: "Status history" }).getByRole("listitem")).toHaveCount(4);

      await admin(request, token, `/orders/${order.id}/status`, { status: "DELIVERED" });
      delivered = true;
      await reload(page);
      await expect(page.getByText("Your order was delivered")).toBeVisible();
      await expect(currentStep(page)).toHaveCount(0);
      await expect(page.getByTestId("payment-status")).toHaveText("Paid");

      // It is now a previous order.
      await page.goto("/orders?tab=past");
      await expect(page.getByRole("article", { name: `#${order.orderNumber}` }).getByText("Delivered")).toBeVisible();
      await page.getByRole("link", { name: `View order #${order.orderNumber}` }).click();

      // Rate it once.
      await page.getByRole("button", { name: "Rate your order" }).click();
      const dialog = page.getByRole("dialog", { name: "How was your order?" });
      await dialog.getByRole("button", { name: "Submit rating" }).click();
      await expect(dialog.getByText("Choose a rating from 1 to 5 stars.")).toBeVisible();
      await dialog.getByRole("radio", { name: "5 stars, Excellent" }).check({ force: true });
      await dialog.getByLabel(/Write your review/).fill("Arrived quickly and well packed");
      await dialog.getByRole("button", { name: "Submit rating" }).click();
      await expect(dialog).toBeHidden();
      const rating = page.getByRole("region", { name: "Your rating" });
      await expect(rating.getByRole("img", { name: "5 out of 5 stars" })).toBeVisible();
      await expect(rating.getByText("Arrived quickly and well packed")).toBeVisible();
      await expect(page.getByRole("button", { name: "Rate your order" })).toHaveCount(0);

      // The backend refuses a second rating.
      await expect(api(page, "POST", `/orders/${order.id}/review`, { rating: 1 })).rejects.toThrow(/409/);
    } finally {
      // Return the sold test unit so repeated runs don't drain the seeded stock.
      if (delivered) {
        await admin(request, token, `/inventory/variants/${variantId}/adjust`, {
          quantity: 1,
          movementType: "RETURN",
          note: "E2E orders test: return test unit",
        });
      }
      await clearCustomer(page);
    }
  });
});
