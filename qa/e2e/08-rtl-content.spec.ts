import { devices, expect, test, type Page } from "@playwright/test";
import { adminStatus, asAdmin, asCustomer, customerLogin, openCustomerOrder, placeOrder, receivedOrder, sendErpApproval, shot } from "./helpers";
import { ensureArabicBranch } from "./db";

/**
 * Arabic user content on the (LTR-only) customer site: <html lang="en" dir="ltr"> is fixed, so only the Arabic CONTENT has to render
 * correctly (per-block direction via dir="auto" / <bdi>, wrapping, preserved line breaks, no horizontal overflow).
 */
test.describe.configure({ mode: "serial" });

const AR = "تم تأكيد طلبك بنجاح، وسيتم تجهيزه خلال ٢٤ ساعة. شكرًا لثقتك بنا!";
const MIXED = "طلبك رقم ORE-2026 جاهز للاستلام من فرع Olaya (العليا) - الدفع: 150.00 SAR، رمز: AB-12";
const LONG_AR = "السلام عليكم،\nنأسف للتأخير في تجهيز طلبك.\n\nسيصلك الطلب خلال يومين عمل، وسنتواصل معك قبل التسليم.\nشكرًا لصبرك وتفهمك.";
const REASON_AR = "وصل المنتج تالفًا،\nوالعبوة مكسورة (Hydrating Serum) من الداخل.";
const REFUND_NOTE_AR = "تمت الموافقة على طلب الاسترداد.\nيرجى إرسال رقم الآيبان (IBAN) الخاص بك.";

let deliveryId = "";
let pickupId = "";
let refundOrderId = "";

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

test("r1. set up Arabic notes (delivery), Arabic pickup branch, Arabic refund", async () => {
  const delivery = await placeOrder({ type: "DELIVERY" });
  deliveryId = delivery.id;
  expect((await adminStatus(delivery.id, "CONFIRMED", AR)).status).toBe(200);
  expect((await sendErpApproval(delivery)).status()).toBeLessThan(300);
  expect((await adminStatus(delivery.id, "PREPARING", MIXED)).status).toBe(200);
  expect((await adminStatus(delivery.id, "OUT_FOR_DELIVERY", LONG_AR)).status).toBe(200);
  const stored = (await asCustomer("get", `/orders/${delivery.id}`)).data.statusHistory as { toStatus: string; note: string | null }[];
  expect(stored.find((h) => h.toStatus === "OUT_FOR_DELIVERY")!.note).toBe(LONG_AR); // newlines kept

  const pickup = await placeOrder({ type: "PICKUP", basket: "single" });
  pickupId = pickup.id;
  const branchId = await ensureArabicBranch();
  const put = await asAdmin("put", `/orders/${pickup.id}/pickup`, { branchId });
  expect(put.status, JSON.stringify(put.body)).toBe(200);
  expect((await adminStatus(pickup.id, "CONFIRMED", "طلبك مؤكد، يمكنك الاستلام من الفرع")).status).toBe(200);

  const refundOrder = await receivedOrder("DELIVERY");
  refundOrderId = refundOrder.id;
  const created = await asCustomer("post", `/orders/${refundOrder.id}/refund-requests`, { items: [{ orderItemId: refundOrder.items[0]!.id, quantity: 1 }], reason: REASON_AR });
  expect(created.status, JSON.stringify(created.body)).toBeLessThan(300);
  const requestId = (created.data.request ?? created.data).id as string;
  expect((await asAdmin("patch", `/orders/admin/refund-requests/${requestId}`, { status: "APPROVED", note: REFUND_NOTE_AR })).status).toBe(200);
});

for (const [label, ctx] of [["desktop", { viewport: { width: 1440, height: 900 } }], ["mobile", { ...devices["Pixel 7"] }]] as const) {
  test(`r2. ${label}: Arabic / mixed / multi-line notes and the tracking timeline`, async ({ browser }) => {
    const context = await browser.newContext(ctx);
    const page = await context.newPage();
    await customerLogin(page);
    await openCustomerOrder(page, deliveryId);
    const history = page.getByRole("list", { name: "Status history" });
    await expect(history).toBeVisible();
    const notes = history.getByTestId("status-note");
    await expect(notes).toHaveCount(3);

    const info = await notes.evaluateAll((els) => els.map((el) => {
      const bdi = el.querySelector("bdi")!;
      const r = el.getBoundingClientRect();
      return { text: (bdi as HTMLElement).innerText, bdiDir: bdi.getAttribute("dir"), pDir: getComputedStyle(el).direction, white: getComputedStyle(el).whiteSpace, right: r.right, width: window.innerWidth, lines: (bdi as HTMLElement).innerText.split("\n").length };
    }));
    const byText = (needle: string) => info.find((i) => i.text.includes(needle))!;
    expect(byText("تم تأكيد").text).toBe(AR);
    expect(byText("جاهز للاستلام").text).toBe(MIXED);          // punctuation/number/latin order preserved logically
    expect(byText("السلام عليكم").text).toBe(LONG_AR);          // 5 lines incl. blank line preserved in the text
    expect(byText("السلام عليكم").lines).toBe(5);
    for (const i of info) { expect(i.bdiDir).toBe("auto"); expect(i.white).toContain("pre-line"); expect(i.right).toBeLessThanOrEqual(i.width); }
    await noHorizontalOverflow(page);
    // an Arabic-capable web font is loaded for the Arabic glyphs (not just a system fallback)
    await expect.poll(() => page.evaluate(() => [...document.fonts].some((f) => /Noto.?Sans.?Arabic/i.test(f.family) && f.status === "loaded"))).toBe(true);
    // the rendered long note really breaks into several lines
    const longBox = await notes.filter({ hasText: "السلام عليكم" }).boundingBox();
    const oneLineBox = await notes.filter({ hasText: "تم تأكيد" }).boundingBox();
    const lh = await notes.filter({ hasText: "السلام عليكم" }).evaluate((el) => parseFloat(getComputedStyle(el).lineHeight)); expect(longBox!.height).toBeGreaterThanOrEqual(lh * 5); expect(oneLineBox!.height).toBeGreaterThan(0);
    await shot(history, "customer", `customer-rtl-notes-timeline-${label}`);
    if (label === "mobile") await shot(page, "customer", "customer-rtl-notes-mobile-viewport", { fullPage: false, scrollTo: page.getByRole("heading", { name: "Status history" }) });
    else await shot(page, "customer", "customer-rtl-order-tracking-desktop");

    // tracker (stepper) is unaffected and in a single reading order
    await expect(page.getByRole("list", { name: "Order progress" })).toBeVisible();
    await context.close();
  });

  test(`r3. ${label}: pickup branch with Arabic name and address`, async ({ browser }) => {
    const context = await browser.newContext(ctx);
    const page = await context.newPage();
    await customerLogin(page);
    await openCustomerOrder(page, pickupId);
    const panel = page.getByRole("heading", { name: "Pickup information" }).locator("..");
    await expect(panel).toContainText("فرع العليا");
    await expect(panel.getByTestId("pickup-branch-address")).toContainText("شارع العليا ١٢ (بجوار Starbucks)");
    const dirs = await panel.locator("p").evaluateAll((ps) => ps.map((p) => ({ text: (p as HTMLElement).innerText, dir: p.getAttribute("dir"), bdi: !!p.querySelector("bdi"), cs: getComputedStyle(p).direction, align: getComputedStyle(p).textAlign })));
    console.log(label, JSON.stringify(dirs));
    await noHorizontalOverflow(page);
    await shot(panel, "customer", `customer-rtl-pickup-branch-${label}`);
    await context.close();
  });

  test(`r4. ${label}: refund request with Arabic reason and Arabic admin note`, async ({ browser }) => {
    const context = await browser.newContext(ctx);
    const page = await context.newPage();
    await customerLogin(page);
    await openCustomerOrder(page, refundOrderId);
    const card = page.getByRole("article", { name: /^Refund request,/ }).first();
    await expect(card).toContainText("وصل المنتج تالفًا");
    await expect(card).toContainText("تمت الموافقة على طلب الاسترداد");
    const probe = await card.evaluate((el) => {
      const reason = [...el.querySelectorAll("p")].find((p) => p.textContent?.includes("وصل المنتج"))!;
      const note = el.querySelector("[data-testid=status-note]")!;
      return { reasonDir: reason.getAttribute("dir"), reasonText: (reason as HTMLElement).innerText, reasonWhite: getComputedStyle(reason).whiteSpace, noteText: (note as HTMLElement).innerText, noteBdi: note.querySelector("bdi")?.getAttribute("dir") };
    });
    console.log(label, JSON.stringify(probe));
    expect(probe.reasonText).toContain("\n");
    expect(probe.noteText).toContain("\n");
    await noHorizontalOverflow(page);
    await shot(card, "customer", `customer-rtl-refund-${label}`);
    await context.close();
  });
}
