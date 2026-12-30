import { expect, test, type Page } from "@playwright/test";
import { ADMIN, adminLogin, adminStatus, asAdmin, asCustomer, dialog, placeOrder, receivedOrder, shot } from "./helpers";

/** Admin dark mode (next-themes, storage key "theme"). The customer website has no dark mode (checked separately). */
test.describe.configure({ mode: "serial" });

const IBAN = "SA0380000000608010167519";
const ids: Record<string, string> = {};

/** Text elements under `root` whose text/background contrast is below `min` (alpha-composited against the nearest opaque ancestors). */
async function lowContrast(page: Page, rootSelector = "body", min = 4.5) {
  return page.evaluate(({ rootSelector, min }) => {
    const parse = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) { const lab = c.match(/color\(srgb ([^)]+)\)/); if (lab) { const p = lab[1]!.split(/[ /]+/).map(Number); return [p[0]! * 255, p[1]! * 255, p[2]! * 255, p[3] ?? 1]; } return null; } const p = m[1]!.split(/[ ,/]+/).map(Number); return [p[0]!, p[1]!, p[2]!, p[3] ?? 1]; };
    const lum = (r: number, g: number, b: number) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const bgOf = (el: Element) => { const stack: number[][] = []; let n: Element | null = el; while (n) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3]! > 0) { stack.push(c); if (c[3] === 1) break; } n = n.parentElement; } let base = [11, 11, 15]; for (const c of stack.reverse()) base = base.map((v, i) => c[i]! * c[3]! + v * (1 - c[3]!)); return base; };
    const out: string[] = [];
    const root = document.querySelector(rootSelector)!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const el = t.parentElement; if (!el || seen.has(el) || !t.textContent?.trim()) continue; seen.add(el);
      const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none") continue;
      const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
      if (el.closest("[aria-hidden=true], nextjs-portal, .sr-only")) continue;
      const fg = parse(cs.color); if (!fg) continue; const bg = bgOf(el);
      const a = fg[3]!; const fgc = [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a));
      const l1 = lum(fgc[0]!, fgc[1]!, fgc[2]!), l2 = lum(bg[0]!, bg[1]!, bg[2]!);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const disabled = !!el.closest(":disabled, [aria-disabled=true]");
      if (ratio < (disabled ? 3 : min)) out.push(`${ratio.toFixed(2)} "${t.textContent!.trim().slice(0, 40)}" fg=${cs.color} bg=rgb(${bg.map(Math.round)})${disabled ? " [disabled]" : ""}`);
    }
    return out;
  }, { rootSelector, min });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
});

test("k1. set up: gate order (confirmed, not approved), refund requested, refund approved with IBAN, payout processing", async () => {
  const gate = await placeOrder({ type: "DELIVERY", basket: "single" });
  expect((await adminStatus(gate.id, "CONFIRMED", "Confirmed - thank you")).status).toBe(200);
  ids.gate = gate.id;

  const requested = await receivedOrder("DELIVERY");
  const r1 = await asCustomer("post", `/orders/${requested.id}/refund-requests`, { items: [{ orderItemId: requested.items[0]!.id, quantity: 1 }], reason: "Both items arrived damaged" });
  expect(r1.status).toBeLessThan(300);
  ids.requested = requested.id;

  const paying = await receivedOrder("DELIVERY");
  const r2 = await asCustomer("post", `/orders/${paying.id}/refund-requests`, { items: [{ orderItemId: paying.items[0]!.id, quantity: 1 }], reason: "Wrong item" });
  const rid = (r2.data.request ?? r2.data).id as string;
  expect((await asAdmin("patch", `/orders/admin/refund-requests/${rid}`, { status: "APPROVED", note: "Approved - send IBAN" })).status).toBe(200);
  expect((await asCustomer("put", `/orders/${paying.id}/refund-requests/${rid}/payout`, { payoutMethod: "IBAN", destination: IBAN })).status).toBeLessThan(300);
  // Returned goods are inspected before a payout can start.
  const inspected = await asAdmin("post", `/orders/admin/refund-requests/${rid}/inspection`, { items: [{ orderItemId: paying.items[0]!.id, receivedQuantity: 1, inspectionOutcome: "DAMAGED" }] });
  expect(inspected.status, JSON.stringify(inspected.body)).toBeLessThan(300);
  ids.paying = paying.id;
  ids.payingRequest = rid;
});

test("k2. dark: order detail with ERP badge, gate dialog and timeline", async ({ page }) => {
  await adminLogin(page);
  await page.goto(`${ADMIN}/orders/${ids.gate}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Pending Approval").first()).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await shot(page, "admin", "admin-dark-order-erp-pending");
  console.log("LOW CONTRAST order page:", JSON.stringify(await lowContrast(page, "main")));
  await page.getByRole("button", { name: "Start preparing" }).click();
  await expect(dialog(page).getByText("Awaiting ERP Approval")).toBeVisible();
  await shot(page, "admin", "admin-dark-erp-gate-dialog", { fullPage: false });
  console.log("LOW CONTRAST gate dialog:", JSON.stringify(await lowContrast(page, "[role=dialog]")));
  await dialog(page).getByRole("button", { name: "OK" }).click();

  // timeline of a completed order
  const done = await receivedOrder("DELIVERY");
  await page.goto(`${ADMIN}/orders/${done.id}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Timeline", exact: true })).toBeVisible();
  await shot(page, "admin", "admin-dark-order-delivered-timeline");
  console.log("LOW CONTRAST delivered order:", JSON.stringify(await lowContrast(page, "main")));
});

test("k3. dark: refund card, action dialogs (approve, process, result), reveal dialog, refunds list", async ({ page }) => {
  await adminLogin(page);
  // requested -> approve dialog
  await page.goto(`${ADMIN}/orders/${ids.requested}`, { waitUntil: "domcontentloaded" });
  const card = page.getByRole("article", { name: /^Refund request / }).first();
  await expect(card).toBeVisible();
  await shot(card, "admin", "admin-dark-refund-request-card");
  console.log("LOW CONTRAST refund card:", JSON.stringify(await lowContrast(page, "article[aria-label^='Refund request']")));
  await card.getByRole("button", { name: "Approve" }).click();
  await expect(dialog(page)).toBeVisible();
  await shot(page, "admin", "admin-dark-refund-approve-dialog", { fullPage: false });
  console.log("LOW CONTRAST approve dialog:", JSON.stringify(await lowContrast(page, "[role=dialog]")));
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  // approved with IBAN -> process dialog -> reveal dialog
  await page.goto(`${ADMIN}/orders/${ids.paying}`, { waitUntil: "domcontentloaded" });
  const payCard = page.getByRole("article", { name: /^Refund request / }).first();
  await payCard.getByRole("button", { name: "Start payout" }).click();
  await expect(dialog(page)).toBeVisible();
  await shot(page, "admin", "admin-dark-refund-process-dialog", { fullPage: false });
  console.log("LOW CONTRAST process dialog:", JSON.stringify(await lowContrast(page, "[role=dialog]")));
  await dialog(page).getByRole("button", { name: "Start payout" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(payCard.getByRole("button", { name: "Record result" })).toBeVisible();
  await payCard.getByRole("button", { name: "Record result" }).click();
  const d = dialog(page);
  await d.getByLabel("Payout reference").fill("TRX-DARK-1");
  await d.getByRole("button", { name: "Save result" }).click(); // checkbox unchecked -> inline error visible
  await expect(d.getByText("Confirm that the transfer was really completed")).toBeVisible();
  await shot(page, "admin", "admin-dark-refund-result-dialog", { fullPage: false });
  console.log("LOW CONTRAST result dialog:", JSON.stringify(await lowContrast(page, "[role=dialog]")));
  await d.getByRole("button", { name: "Cancel" }).click();

  await payCard.getByRole("button", { name: "Reveal payout destination" }).click();
  await dialog(page).getByRole("button", { name: /Reveal and audit/ }).click();
  await expect(dialog(page).getByTestId("revealed-destination")).toContainText(IBAN);
  await shot(page, "admin", "admin-dark-refund-reveal-destination", { fullPage: false });
  console.log("LOW CONTRAST reveal dialog:", JSON.stringify(await lowContrast(page, "[role=dialog]")));
  await dialog(page).getByText("Close", { exact: true }).click();
  await shot(payCard, "admin", "admin-dark-refund-request-card-processing");

  // refunds list
  await page.goto(`${ADMIN}/orders/refunds`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("article", { name: /^Refund request / }).first()).toBeVisible();
  await shot(page, "admin", "admin-dark-refund-list", { fullPage: false });
  console.log("LOW CONTRAST refund list:", JSON.stringify(await lowContrast(page, "main")));
});
