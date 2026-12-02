import { expect, test, type Page } from "@playwright/test";

import { Api, SUPER_ADMIN, ensurePendingOrders, requireBackend, settle, signIn, watchPage } from "./support";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "mobile", width: 390, height: 844 },
] as const;

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** Polls so slide-in/zoom animations can finish before measuring. */
async function expectInsideViewport(page: Page, locator: ReturnType<Page["locator"]>) {
  const viewport = page.viewportSize()!;
  await expect
    .poll(async () => {
      const box = await locator.boundingBox();
      if (!box) return "not rendered";
      if (box.x < -1 || box.x + box.width > viewport.width + 1) return `outside: x=${box.x} width=${box.width}`;
      return "inside";
    })
    .toBe("inside");
}

test.describe("Responsive layout (real API)", () => {
  requireBackend();

  const ids: Record<string, string> = {};

  test.beforeAll(async () => {
    const api = await Api.admin(SUPER_ADMIN);
    await ensurePendingOrders(api, 1);
    ids.order = (await api.data("/admin/orders?status=PENDING&limit=1")).items[0].id;
    ids.user = (await api.data("/admin/users?role=CUSTOMER&limit=1")).items[0].id;
    await api.dispose();
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name} (${viewport.width}px): pages fit, navigation and dialogs work`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const problems = watchPage(page);
      await signIn(page, SUPER_ADMIN);

      const paths = [
        "/",
        "/products",
        "/branches",
        "/erp-sync",
        "/categories",
        "/brands",
        "/inventory",
        "/orders",
        `/orders/${ids.order}`,
        "/users",
        `/users/${ids.user}`,
        "/reviews",
        "/analytics",
        "/audit-logs",
      ];
      for (const path of paths) {
        await page.goto(path);
        await settle(page);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await horizontalOverflow(page), `${path} must not scroll sideways`).toBeLessThanOrEqual(1);
        const name = path === "/" ? "dashboard" : path.slice(1).replace(/\//g, "_").slice(0, 40);
        await page.screenshot({ path: testInfo.outputPath(`${viewport.name}-${name}.png`) });
      }

      if (viewport.name === "mobile") {
        await page.goto("/");
        await settle(page);
        await page.getByRole("button", { name: "Toggle navigation" }).click();
        const drawer = page.locator('[data-mobile="true"]');
        await expect(drawer.getByRole("link", { name: "Orders", exact: true })).toBeVisible();
        await drawer.getByRole("link", { name: "Orders", exact: true }).click();
        await page.waitForURL(/\/orders$/);
        await expect(drawer).toHaveCount(0);
      }

      await page.goto(`/orders/${ids.order}`);
      await settle(page);
      await page.getByRole("button", { name: "Cancel order" }).first().click();
      const statusDialog = page.getByRole("dialog");
      await expect(statusDialog).toBeVisible();
      await expectInsideViewport(page, statusDialog);
      await expect(statusDialog.getByRole("button", { name: "Keep as is" })).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`${viewport.name}-order-dialog.png`) });
      await statusDialog.getByRole("button", { name: "Keep as is" }).click();
      await expect(statusDialog).toHaveCount(0);

      await page.goto("/audit-logs");
      await settle(page);
      await page.getByRole("button", { name: /^View details of/ }).first().click();
      const sheet = page.getByRole("dialog");
      await expect(sheet.getByText("Performed by")).toBeVisible();
      await expectInsideViewport(page, sheet);
      await page.screenshot({ path: testInfo.outputPath(`${viewport.name}-audit-drawer.png`) });

      expect(problems).toEqual([]);
    });
  }
});
