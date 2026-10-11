import { execSync } from "node:child_process";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

/**
 * Runs against the real backend and the customer's seeded notifications (seeded password Customer@123456).
 * Test data: the notifications this spec reads are put back to their original read state afterwards
 * (the API can't mark a notification unread, so `support/notification-read-state.mts` does it in the database).
 */
const CUSTOMER_PASSWORD = "Customer@123456";
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const BACKEND_DIR = path.resolve(__dirname, "../../backend");
const READ_STATE_SCRIPT = path.resolve(__dirname, "support/notification-read-state.mts");

test.describe.configure({ mode: "serial" });

function notificationsCustomerPhone(projectName: string) {
  // Separate from the other specs' customers so parallel runs never share notifications.
  return projectName === "mobile" ? "01000000029" : "01000000028";
}

const toE164 = (phone: string) => `+20${phone.slice(1)}`;

async function signIn(page: Page, phone: string, next?: string) {
  await page.goto(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(CUSTOMER_PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(next ? new RegExp(`${next.replace(/\//g, "\\/")}$`) : /\/account$/);
  await page.waitForLoadState("networkidle");
}

/** Calls the API with the signed-in customer's token; resolves with the HTTP status and data. */
async function api<T = unknown>(page: Page, path: string): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ apiUrl, path }) => {
      const session = (await fetch("/api/auth/session").then((response) => response.json())) as { data: { accessToken: string } };
      const response = await fetch(`${apiUrl}${path}`, { headers: { Authorization: `Bearer ${session.data.accessToken}` } });
      const json = (await response.json().catch(() => ({}))) as { data?: unknown };
      return { status: response.status, data: json.data };
    },
    { apiUrl: API_URL, path },
  ) as Promise<{ status: number; data: T }>;
}

interface Notification {
  id: string;
  type: string;
  title: string;
  isRead: boolean;
  readAt: string | null;
  data: Record<string, unknown> | null;
}

async function listNotifications(page: Page) {
  const { status, data } = await api<{ items: Notification[] }>(page, "/notifications?page=1&limit=20");
  expect(status, `GET /notifications -> ${status}`).toBe(200);
  return data.items;
}

async function unreadCount(page: Page) {
  const { status, data } = await api<{ unreadCount: number }>(page, "/notifications/unread-count");
  expect(status).toBe(200);
  return data.unreadCount;
}

function setReadState(phone: string, entries: { id: string; readAt: string | null }[]) {
  execSync(`npx tsx "${READ_STATE_SCRIPT}"`, {
    cwd: BACKEND_DIR,
    env: { ...process.env, NOTIFICATION_READ_STATE: JSON.stringify({ userPhone: toE164(phone), entries }) },
    stdio: "pipe",
  });
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const shortcut = (page: Page) => page.getByRole("link", { name: /^Notifications/ }).filter({ hasText: "Order updates and beauty offers" });

test.describe("notifications", () => {
  test("guests are sent to sign in and come back to their notifications", async ({ page }, testInfo) => {
    await page.goto("/account/notifications");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fnotifications$/);
    await signIn(page, notificationsCustomerPhone(testInfo.project.name), "/account/notifications");
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  });

  test("a customer reads their notifications, marks one read and opens an order update", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const mobile = testInfo.project.name === "mobile";
    const phone = notificationsCustomerPhone(testInfo.project.name);

    await signIn(page, phone);
    const original = await listNotifications(page);
    const orderUpdate = original.find((item) => item.type === "ORDER_STATUS" && typeof item.data?.orderId === "string");
    const other = original.find((item) => item !== orderUpdate);
    expect(orderUpdate, "the seeded customer has an order update").toBeTruthy();
    expect(other, "the seeded customer has another notification").toBeTruthy();
    const touched = [orderUpdate!, other!];
    const restore = () => setReadState(phone, touched.map(({ id, readAt }) => ({ id, readAt })));

    // Start from two unread notifications, whatever earlier runs left behind.
    setReadState(phone, touched.map(({ id }) => ({ id, readAt: null })));
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    try {
      const unread = await unreadCount(page);
      expect(unread).toBeGreaterThanOrEqual(2);

      // The account shortcut shows the unread count and opens the page.
      await page.reload();
      await expect(shortcut(page)).toContainText(`${unread} unread`);
      await shortcut(page).click();
      await expect(page).toHaveURL(/\/account\/notifications$/);
      await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();

      // Every notification from the API, newest first, with the unread ones announced.
      const items = await listNotifications(page);
      const articles = page.getByRole("article");
      await expect(articles).toHaveCount(items.length);
      for (const [index, item] of items.entries()) {
        await expect(articles.nth(index).getByRole("heading", { level: 3 })).toHaveText(item.isRead ? item.title : `Unread: ${item.title}`);
      }
      await expect(page.getByRole("tab", { name: /Unread/ })).toContainText(String(unread));
      if (mobile) await expectNoHorizontalOverflow(page);

      // Marking one read updates the card, the count and the backend.
      const otherCard = page.getByRole("article", { name: new RegExp(other!.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) });
      await otherCard.getByRole("button", { name: `Mark “${other!.title}” as read` }).click();
      await expect(page.getByRole("status").filter({ hasText: `“${other!.title}” marked as read.` })).toBeAttached();
      await expect(otherCard.getByRole("button", { name: /Mark/ })).toHaveCount(0);
      await expect(otherCard.getByRole("heading", { level: 3 })).toHaveText(other!.title);
      await expect(page.getByRole("tab", { name: /Unread/ })).toContainText(String(unread - 1));
      await expect.poll(() => unreadCount(page)).toBe(unread - 1);

      // Opening the order update goes to that order and marks it read.
      const orderId = orderUpdate!.data!.orderId as string;
      const orderLink = page.getByRole("link", { name: `Unread: ${orderUpdate!.title}` });
      await expect(orderLink).toHaveAttribute("href", `/orders/${orderId}`);
      await orderLink.click();
      await expect(page).toHaveURL(new RegExp(`/orders/${orderId}$`));
      await expect(page.getByRole("heading", { level: 1 })).toContainText(String(orderUpdate!.data!.orderNumber ?? ""));
      await expect.poll(() => unreadCount(page)).toBe(unread - 2);
      const after = await listNotifications(page);
      expect(after.find((item) => item.id === orderUpdate!.id)?.isRead).toBe(true);

      // Back on the account page the count has followed.
      await page.goto("/account");
      if (unread - 2 > 0) await expect(shortcut(page)).toContainText(`${unread - 2} unread`);
      else await expect(shortcut(page)).not.toContainText("unread");
      if (mobile) await expectNoHorizontalOverflow(page);

      expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    } finally {
      restore();
    }
  });
});
