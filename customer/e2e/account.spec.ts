import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Runs against the real backend and seeded data (seeded password Customer@123456).
 * Test data: the profile is restored, and addresses, wishlist and cart are emptied afterwards.
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const CLEANSER_SLUG = "cerave-foaming-facial-cleanser";
const SERUM_SLUG = "the-ordinary-hyaluronic-acid-2-b5";

test.describe.configure({ mode: "serial" });

function accountCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share a profile, cart or wishlist.
  return projectName === "mobile" ? "01000000023" : "01000000022";
}

async function signIn(page: Page, phone: string, next?: string) {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(next ? new RegExp(`${next.replace(/\//g, "\\/")}$`) : /\/account$/);
  await page.waitForLoadState("networkidle");
}

/** Calls the API with the signed-in customer's token, exactly as the app does. */
async function api<T = unknown>(page: Page, method: "GET" | "DELETE" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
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

interface Profile {
  fullName: string;
  email: string | null;
  gender: string | null;
  dateOfBirth: string | null;
}

interface CatalogProduct {
  id: string;
  name: string;
  variants: { id: string; sizeValue: number }[];
}

async function catalogProduct(request: APIRequestContext, slug: string): Promise<CatalogProduct> {
  const response = await request.get(`${API_URL}/catalog/products/${slug}`);
  expect(response.ok(), `seeded product ${slug} must exist`).toBe(true);
  return ((await response.json()) as { data: CatalogProduct }).data;
}

async function clearAddresses(page: Page) {
  const addresses = await api<{ id: string }[]>(page, "GET", "/users/addresses");
  for (const address of addresses) await api(page, "DELETE", `/users/addresses/${address.id}`);
}

async function clearWishlistAndCart(page: Page) {
  const wishlist = await api<{ items: { productId: string }[] }>(page, "GET", "/wishlist");
  for (const item of wishlist.items) await api(page, "DELETE", `/wishlist/items/${item.productId}`);
  await api(page, "DELETE", "/cart/clear");
}

async function openFromAccount(page: Page, link: RegExp) {
  await page.goto("/account");
  await page.getByRole("main").getByRole("link", { name: link }).click();
}

test.describe("account", () => {
  test("guests are sent to sign in and come back to their wishlist", async ({ page }, testInfo) => {
    await page.goto("/wishlist");
    await expect(page).toHaveURL(/\/login\?next=%2Fwishlist$/);
    await page.goto("/account/addresses");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Faddresses$/);

    await signIn(page, accountCustomerPhone(testInfo.project.name), "/wishlist");
    await expect(page.getByRole("heading", { level: 1, name: "My wishlist" })).toBeVisible();
  });

  test("a customer edits their profile and the change is saved on the backend", async ({ page }, testInfo) => {
    const phone = accountCustomerPhone(testInfo.project.name);
    await signIn(page, phone);
    const original = await api<Profile>(page, "GET", "/users/me");
    const email = `e2e-account-${phone}@orecare.test`;

    try {
      const details = page.getByRole("region", { name: "Personal details" });
      await details.getByRole("button", { name: "Edit profile" }).click();
      const form = page.getByRole("form", { name: "Edit personal details" });
      await expect(form.getByLabel("Mobile number")).toBeDisabled();

      await form.getByLabel("Email (optional)").fill("not-an-email");
      await form.getByRole("button", { name: "Save changes" }).click();
      await expect(form.getByText("Enter a valid email address, e.g. name@example.com")).toBeVisible();

      await form.getByLabel("Full name").fill("Salma Account");
      await form.getByLabel("Email (optional)").fill(email);
      await form.getByLabel("Gender (optional)").selectOption("FEMALE");
      await form.getByLabel("Date of birth (optional)").fill("1995-04-12");
      await form.getByRole("button", { name: "Save changes" }).click();

      await expect(form).toBeHidden();
      await expect(page.getByRole("heading", { level: 1, name: "Hi, Salma" })).toBeVisible();
      await expect(details.getByText(email)).toBeVisible();
      await expect(details.getByText("Female")).toBeVisible();
      await expect(details.getByText("April 12, 1995")).toBeVisible();

      const saved = await api<Profile>(page, "GET", "/users/me");
      expect(saved).toMatchObject({ fullName: "Salma Account", email, gender: "FEMALE", dateOfBirth: "1995-04-12" });

      await page.waitForLoadState("networkidle");
      await page.reload();
      await expect(details.getByText("Salma Account")).toBeVisible();
    } finally {
      await api(page, "PATCH", "/users/me", {
        fullName: original.fullName,
        email: original.email,
        gender: original.gender,
        dateOfBirth: original.dateOfBirth,
      });
    }
  });

  test("a customer adds, edits, defaults and deletes delivery addresses", async ({ page }, testInfo) => {
    await signIn(page, accountCustomerPhone(testInfo.project.name));
    await clearAddresses(page);

    try {
      await openFromAccount(page, /Addresses/);
      await expect(page).toHaveURL(/\/account\/addresses$/);
      await expect(page.getByRole("heading", { level: 1, name: "Delivery addresses" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "No saved addresses yet" })).toBeVisible();

      const addAddress = async (label: string, street: string) => {
        await page.getByRole("button", { name: "Add new address" }).click();
        const form = page.getByRole("form", { name: "Add a new address" });
        await form.getByLabel("City").selectOption({ label: "Cairo" });
        await form.getByLabel("Area").selectOption({ label: "Nasr City" });
        await form.getByLabel("Street address").fill(street);
        await form.getByLabel("Building").fill("15");
        await form.getByLabel("Save as").fill(label);
        await form.getByRole("button", { name: "Save address" }).click();
        await expect(form).toBeHidden();
      };

      await addAddress("Home", "Abbas El Akkad");
      const home = page.getByRole("article", { name: "Home" });
      await expect(home).toBeVisible();
      await expect(home.getByText("Default address")).toBeVisible();
      await expect(home.getByText("Nasr City, Cairo")).toBeVisible();

      await home.getByRole("button", { name: "Edit Home address" }).click();
      const editForm = page.getByRole("form", { name: "Edit address" });
      await expect(editForm.getByLabel("This is your default address")).toBeDisabled();
      await editForm.getByLabel("Building").fill("22");
      await editForm.getByRole("button", { name: "Save changes" }).click();
      await expect(editForm).toBeHidden();
      await expect(home.getByText("Abbas El Akkad, Building 22")).toBeVisible();

      await addAddress("Work", "Makram Ebeid");
      const work = page.getByRole("article", { name: "Work" });
      await expect(work.getByText("Default address")).toHaveCount(0);
      await work.getByRole("button", { name: "Set Work as default address" }).click();
      await expect(work.getByText("Default address")).toBeVisible();
      await expect(home.getByText("Default address")).toHaveCount(0);

      await work.getByRole("button", { name: "Delete Work address" }).click();
      const dialog = page.getByRole("alertdialog", { name: "Delete this address?" });
      await expect(dialog.getByText("Another saved address will become your default.")).toBeVisible();
      await dialog.getByRole("button", { name: "Delete address" }).click();
      await expect(dialog).toBeHidden();
      await expect(work).toHaveCount(0);
      await expect(home.getByText("Default address")).toBeVisible();

      const remaining = await api<{ label: string; building: string; isDefault: boolean }[]>(page, "GET", "/users/addresses");
      expect(remaining).toEqual([expect.objectContaining({ label: "Home", building: "22", isDefault: true })]);
    } finally {
      await clearAddresses(page);
    }
  });

  test("a customer removes a saved product and adds another to the cart from the wishlist", async ({ page, request }, testInfo) => {
    await signIn(page, accountCustomerPhone(testInfo.project.name));
    await clearWishlistAndCart(page);
    const cleanser = await catalogProduct(request, CLEANSER_SLUG);
    const serum = await catalogProduct(request, SERUM_SLUG);
    await api(page, "POST", "/wishlist/items", { productId: cleanser.id });
    await api(page, "POST", "/wishlist/items", { productId: serum.id });

    try {
      await openFromAccount(page, /Wishlist/);
      await expect(page).toHaveURL(/\/wishlist$/);
      const grid = page.getByRole("list", { name: "Saved products" });
      await expect(grid.getByRole("listitem")).toHaveCount(2);

      await page.getByRole("button", { name: `Remove ${serum.name} from wishlist` }).click();
      await expect(grid.getByRole("listitem")).toHaveCount(1);
      await expect(page.getByRole("heading", { name: serum.name })).toHaveCount(0);

      const card = grid.getByRole("listitem").filter({ has: page.getByRole("heading", { name: cleanser.name }) });
      const sizes = [...cleanser.variants].sort((a, b) => a.sizeValue - b.sizeValue);
      const size = card.getByLabel(`Size for ${cleanser.name}`);
      if (sizes.length > 1) {
        await card.getByRole("button", { name: `Add to cart: ${cleanser.name}` }).click();
        await expect(card.getByText("Choose a size first")).toBeVisible();
        await size.selectOption(sizes[0]!.id);
      }
      await card.getByRole("button", { name: `Add to cart: ${cleanser.name}` }).click();
      await expect(card.getByText("Added to cart · 1 item in your cart")).toBeVisible();

      const cart = await api<{ items: { variantId: string; quantity: number }[] }>(page, "GET", "/cart");
      expect(cart.items).toEqual([expect.objectContaining({ quantity: 1, variantId: sizes[0]!.id })]);
      const wishlist = await api<{ items: { productId: string }[] }>(page, "GET", "/wishlist");
      expect(wishlist.items.map((item) => item.productId)).toEqual([cleanser.id]);

      await page.getByRole("button", { name: `Remove ${cleanser.name} from wishlist` }).click();
      await expect(page.getByRole("heading", { name: "Your wishlist is empty" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Continue shopping" })).toHaveAttribute("href", "/categories");
    } finally {
      await clearWishlistAndCart(page);
    }
  });
});
