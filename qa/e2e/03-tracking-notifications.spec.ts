import { devices, expect, test } from "@playwright/test";
import { adminOrder, adminStatus, asCustomer, customerLogin, openCustomerOrder, placeOrder, sendErpApproval, shot, CUSTOMER } from "./helpers";

test.describe.configure({ mode: "serial" });

const TAG = Date.now().toString(36);
const MULTILINE = `Line one ${TAG}\nLine two of the note\nLine three - thank you`;
// Notes keep their line breaks (only runs of spaces/tabs collapse, 3+ newlines become one blank line).
const MULTILINE_STORED = MULTILINE;
const ARABIC = `جاري تجهيز طلبك الآن، شكرًا لثقتك بنا ${TAG}`;
const LONG_WORD = "SUPERCALIFRAGILISTICEXPIALIDOCIOUS".repeat(2);
const LONG = `Long note ${TAG}: ${LONG_WORD} - ${"We are doing everything we can to bring your order to you quickly and safely. ".repeat(2)}`.slice(0, 250);

let orderId = "";
let orderNumber = "";

test("c1. set up a delivery order whose statuses carry different notes (and one without)", async () => {
  const order = await placeOrder({ type: "DELIVERY" });
  orderId = order.id; orderNumber = order.orderNumber;
  expect((await adminStatus(orderId, "CONFIRMED", MULTILINE)).status).toBe(200);
  expect((await sendErpApproval(order)).status()).toBeLessThan(300);
  expect((await adminStatus(orderId, "PREPARING", ARABIC)).status).toBe(200);
  expect((await adminStatus(orderId, "OUT_FOR_DELIVERY")).status).toBe(200); // no note
  // customer receipt confirmation: an internal system note is stored, it must never be shown
  const received = await asCustomer("post", `/orders/${orderId}/received`);
  expect(received.status, JSON.stringify(received.body)).toBeLessThan(300);
  const detail = await adminOrder(orderId);
  expect(detail.status).toBe("DELIVERED");
});

test("c2. API: customer history carries each status' own note and never the internal note", async () => {
  const res = await asCustomer("get", `/orders/${orderId}`);
  expect(res.status).toBe(200);
  const hist = res.data.statusHistory as { toStatus: string; note: string | null }[];
  const note = (s: string) => hist.find((h) => h.toStatus === s)?.note ?? null;
  expect(note("CONFIRMED")).toBe(MULTILINE_STORED);
  expect(note("PREPARING")).toBe(ARABIC);
  expect(note("OUT_FOR_DELIVERY")).toBeNull();
  expect(note("DELIVERED")).toBeNull();
  expect(JSON.stringify(res.body)).not.toContain("Customer confirmed receipt");
  expect(JSON.stringify(res.body)).not.toMatch(/internalNote/);
});

test("c3. customer tracking page shows each note under its own status (desktop + mobile)", async ({ page, browser }) => {
  // a long note on a second order, to check wrapping
  const long = await placeOrder({ type: "DELIVERY", basket: "single" });
  expect((await adminStatus(long.id, "CONFIRMED", LONG)).status).toBe(200);

  await customerLogin(page);
  await openCustomerOrder(page, orderId);
  const history = page.getByRole("list", { name: "Status history" });
  await expect(history).toBeVisible();
  const entry = (label: string) => history.getByRole("listitem").filter({ has: page.getByText(label, { exact: true }) });

  const confirmed = entry("Confirmed");
  await expect(confirmed.getByTestId("status-note")).toContainText("Line one");
  await expect(confirmed.getByTestId("status-note")).toContainText("Line three - thank you");
  await expect(confirmed.locator("time")).toBeVisible();

  const preparing = entry("Preparing");
  await expect(preparing.getByTestId("status-note")).toContainText(ARABIC);
  await expect(preparing.getByTestId("status-note")).toHaveAttribute("dir", "auto");

  // statuses without a note render no empty box, and notes are not leaked across statuses
  for (const label of ["Out for delivery", "Delivered", "Pending"]) {
    const e = entry(label).first();
    if (await e.count()) {
      await expect(e.getByTestId("status-note")).toHaveCount(0);
      await expect(e).not.toContainText("Note from ORE Care");
    }
  }
  await expect(confirmed).not.toContainText("جاري");
  await expect(preparing).not.toContainText("Line one");

  // internal / system notes never appear anywhere on the page
  await expect(page.getByText("Customer confirmed receipt")).toHaveCount(0);
  expect(await page.locator("body").innerText()).not.toMatch(/Customer confirmed receipt|internal/i);
  await shot(page, "customer", "customer-order-tracking-notes");
  await shot(history, "customer", "customer-order-tracking-notes-history");

  // long note: wrapped, no horizontal overflow
  await openCustomerOrder(page, long.id);
  const longNote = page.getByTestId("status-note").first();
  await expect(longNote).toContainText("SUPERCALIFRAGILISTIC");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const lb = await longNote.boundingBox();
  expect(lb!.x + lb!.width).toBeLessThanOrEqual(1440);
  await shot(page, "customer", "customer-order-tracking-long-note");

  // mobile (Pixel 7)
  const mobile = await browser.newContext({ ...devices["Pixel 7"] });
  const mpage = await mobile.newPage();
  await customerLogin(mpage);
  await openCustomerOrder(mpage, long.id);
  await expect(mpage.getByTestId("status-note").first()).toContainText("SUPERCALIFRAGILISTIC");
  const mOverflow = await mpage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(mOverflow, "no horizontal scroll on Pixel 7").toBeLessThanOrEqual(1);
  await shot(mpage, "customer", "customer-order-tracking-long-note-mobile", { fullPage: false, scrollTo: mpage.getByRole("heading", { name: "Status history" }) });
  await openCustomerOrder(mpage, orderId);
  await expect(mpage.getByTestId("status-note").first()).toBeVisible();
  await shot(mpage, "customer", "customer-order-tracking-notes-mobile", { fullPage: false, scrollTo: mpage.getByRole("heading", { name: "Status history" }) });
  await mobile.close();
});

test("d. notifications carry the admin note (API + customer UI)", async ({ page }) => {
  const res = await asCustomer("get", "/notifications?limit=100");
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const items = (res.data.items ?? res.data.notifications ?? res.data) as { title: string; message?: string; body?: string; data?: Record<string, unknown> }[];
  const mine = items.filter((n) => (n.data as { orderId?: string } | undefined)?.orderId === orderId);
  expect(mine.length, "notifications of the order").toBeGreaterThanOrEqual(3);
  const text = (n: (typeof items)[number]) => n.message ?? n.body ?? "";
  expect(mine.some((n) => text(n).includes("Line one") && text(n).includes("Note from ORE Care"))).toBe(true);
  expect(mine.some((n) => text(n).includes(ARABIC))).toBe(true);
  expect(mine.map(text).join("\n")).not.toContain("Customer confirmed receipt");
  // notification of a status without a note has no note suffix
  const noNote = mine.filter((n) => /out for delivery/i.test(`${n.title} ${text(n)}`));
  for (const n of noNote) expect(text(n)).not.toContain("Note from ORE Care");

  await customerLogin(page);
  await page.goto(`${CUSTOMER}/account/notifications`, { waitUntil: "domcontentloaded" });
  const article = page.getByRole("article").filter({ hasText: "Line one" }).first();
  await expect(article).toBeVisible();
  await expect(article).toContainText("Note from ORE Care");
  await expect(article).toContainText("Line three - thank you");
  await expect(page.getByRole("article").filter({ hasText: ARABIC }).first()).toBeVisible();
  await expect(page.getByText("Customer confirmed receipt")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Notifications/ }).first()).toBeVisible();
  await shot(page, "customer", "customer-notifications-with-admin-note", { fullPage: false });
});
