import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { queryKeys } from "@/lib/query-keys";
import { useAuthStore } from "@/stores/auth.store";
import { alternative, explained, routine, routineStep, wash } from "@/test/routine-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { CurrentRoutine, GeneratedRoutine } from "@/types/routine";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/account/routine" }));
const service = {
  getCurrentRoutine: vi.fn(), getRoutine: vi.fn(), getRoutines: vi.fn(), generateRoutine: vi.fn(), getAlternatives: vi.fn(), replaceStep: vi.fn(), saveSchedule: vi.fn(), activateRoutine: vi.fn(), deleteRoutine: vi.fn(), addRoutineToCart: vi.fn(),
};
vi.mock("@/services/routine.service", () => service);
const { RoutineView } = await import("@/features/skin-routine/components/routine-view");

const current = (over: Partial<CurrentRoutine> = {}): CurrentRoutine => ({ routine: routine(), readiness: { canGenerate: true, reasons: [] }, ...over });
const none = current({ routine: null });
const generated = (over: Partial<GeneratedRoutine> = {}): GeneratedRoutine => ({ outcome: "COMPLETE", reasons: [], routine: routine({ id: "r-new" }), ...over });
const conflict = (reason: string, status = 409) => new ApiError("server text", status, "CONFLICT", [], { reason });
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const click = async (name: string | RegExp) => fireEvent.click(await button(name));
const region = async (name: string) => within(await screen.findByRole("region", { name }));

beforeEach(() => {
  window.localStorage.clear();
  Object.values(service).forEach((fn) => fn.mockReset());
  service.getCurrentRoutine.mockResolvedValue(current());
  service.getRoutines.mockResolvedValue([]);
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});
afterEach(cleanup);

describe("choosing what goes into the cart", () => {
  const answer = (outcome: string) => ({ items: [{ productId: "p", outcome }], cart: { id: "c", items: [], summary: { totalItems: 1, totalPrice: 1, couponDiscount: 0, total: 1 }, coupon: null } });

  it("adds one product, buys one again only when asked, and can leave out the optional ones", async () => {
    service.addRoutineToCart.mockResolvedValue(answer("ADDED"));
    renderWithClient(<RoutineView />);
    const evening = await region("Evening routine");
    fireEvent.click(evening.getByRole("button", { name: "Add to cart: Test serum" }));
    expect(await evening.findByText("1 added to your cart")).toBeTruthy();
    fireEvent.click(evening.getByRole("button", { name: "Buy again: Test cream" }));
    await waitFor(() => expect(service.addRoutineToCart).toHaveBeenCalledTimes(2));
    await click("Only the essential product");
    await waitFor(() => expect(service.addRoutineToCart).toHaveBeenCalledTimes(3));
    expect(service.addRoutineToCart.mock.calls).toEqual([["r-1", { stepIds: ["s-serum"] }], ["r-1", { stepIds: ["s-cream"], includeOwned: true }], ["r-1", { scope: "REQUIRED" }]]);
  });

  it("offers nothing to buy while the routine must be checked again", async () => {
    service.getCurrentRoutine.mockResolvedValue(current({ routine: routine({ state: { status: "NEEDS_REVIEW", reasons: [] } }) }));
    renderWithClient(<RoutineView />);
    await screen.findByText("Please don't follow this routine for now");
    expect(screen.queryByRole("button", { name: /Add to cart|Buy again|essential/ })).toBeNull();
  });
});

describe("making a routine", () => {
  it("says when routines have not been released", async () => {
    service.getCurrentRoutine.mockRejectedValue(conflict("FEATURE_NOT_AVAILABLE", 403));
    renderWithClient(<RoutineView />);
    expect(await screen.findByText("Routines aren't available yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /try again|Create my routine/i })).toBeNull();
  });

  it("makes one and says when some steps have no product", async () => {
    service.getCurrentRoutine.mockResolvedValue(none);
    service.generateRoutine.mockResolvedValue(generated({ outcome: "PARTIAL" }));
    renderWithClient(<RoutineView />);
    await click("Create my routine");
    expect(await screen.findByText("Your new routine is ready. Some steps have no product yet.")).toBeTruthy();
    expect(await region("Morning routine")).toBeTruthy();
  });

  it("tells a customer who is not ready what is missing, without offering to make one", async () => {
    service.getCurrentRoutine.mockResolvedValue(current({ routine: null, readiness: { canGenerate: false, reasons: [explained("PROFILE_INCOMPLETE", "Some required answers are missing.")] } }));
    renderWithClient(<RoutineView />);
    expect(await screen.findByText("Some required answers are missing.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to my skin profile" }).getAttribute("href")).toBe("/account/skin-profile");
    expect(screen.queryByRole("button", { name: "Create my routine" })).toBeNull();
  });

  it("explains why none was made and keeps the one in use", async () => {
    service.generateRoutine.mockResolvedValue({ outcome: "NO_ELIGIBLE_PRODUCTS", reasons: [explained("NO_ELIGIBLE_PRODUCTS", "We have no checked product yet.")], routine: null });
    renderWithClient(<RoutineView />);
    await click("Create a new routine");
    expect(await screen.findByText("We have no checked product yet.")).toBeTruthy();
    expect(screen.getByText("Your current routine was not changed.")).toBeTruthy();
    expect(screen.getAllByText("Test wash")).toHaveLength(2);
  });

  it("uses the same key again after a lost answer, and a new one after a refusal", async () => {
    service.getCurrentRoutine.mockResolvedValue(none);
    service.generateRoutine.mockRejectedValueOnce(new ApiError("offline", 0)).mockRejectedValueOnce(conflict("ROUTINE_LIMIT", 429)).mockResolvedValue(generated());
    renderWithClient(<RoutineView />);
    await click("Create my routine");
    expect(await screen.findByText(/couldn't reach ORÈ CARE/)).toBeTruthy();
    await click("Create my routine");
    expect(await screen.findByText(/many times today/)).toBeTruthy();
    await click("Create my routine");
    await screen.findByText("Your new routine is ready.");
    const [first, second, third] = service.generateRoutine.mock.calls.map(([key]) => key);
    expect(first).toBe(second);
    expect(third).not.toBe(second);
  });
});

describe("the routine in use", () => {
  it("shows steps, reasons, instructions, gaps and costs, and never a score", async () => {
    renderWithClient(<RoutineView />);
    const morning = await region("Morning routine");
    expect(morning.getByRole("link", { name: "Test wash" }).getAttribute("href")).toBe("/products/p-wash");
    expect(morning.getByText("How to use Test wash")).toBeTruthy();
    expect(morning.getByText("Meant for your skin type")).toBeTruthy();
    expect(morning.getByText("No product has been checked for this step yet.")).toBeTruthy();
    const evening = await region("Evening routine");
    expect(evening.getByText("Up to 2 times a week")).toBeTruthy();
    expect(evening.getByText(/We don't choose them for you/)).toBeTruthy();
    expect(evening.getByText("You have it")).toBeTruthy();
    const cost = await region("Products to buy");
    expect(cost.getByText("200 SAR at today's prices")).toBeTruthy();
    expect(cost.getByText("It was 190 SAR when this routine was created.")).toBeTruthy();
    for (const name of ["Morning routine", "Evening routine", "Products to buy"]) expect(screen.getByRole("region", { name }).textContent).not.toMatch(/score|\bAI\b/i);
  });

  it("hides instructions, the cart and reminders while it is under review", async () => {
    const step = routineStep("s-wash", "Cleanser", wash, { review: [explained("PRODUCT_INFORMATION_CHANGED", "The information about this product has changed.")] });
    step.usage = { ...step.usage!, status: "WITHDRAWN", instructionsEn: null, warningsEn: "Test warning" };
    const base = routine();
    service.getCurrentRoutine.mockResolvedValue(current({
      routine: { ...base, state: { status: "NEEDS_REVIEW", reasons: [explained("PRODUCT_INFORMATION_CHANGED", "Something has changed.")] }, schedule: { morningTime: "07:00", eveningTime: null, timezone: "Asia/Riyadh", remindersEnabled: true }, periods: [{ ...base.periods[0]!, steps: [step] }, { ...base.periods[1]!, steps: [] }] },
    }));
    renderWithClient(<RoutineView />);
    expect(await screen.findByText("Please don't follow this routine for now")).toBeTruthy();
    expect(screen.getByText(/instructions are hidden/)).toBeTruthy();
    expect(screen.getByText("Test warning")).toBeTruthy(); // a warning always stays
    expect(screen.queryByRole("button", { name: /to cart/ })).toBeNull();
    expect((screen.getByRole("checkbox", { name: "Remind me at these times" }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Create a new routine" })).toBeTruthy();
  });

  it("offers a new routine but no swaps after the answers changed", async () => {
    service.getCurrentRoutine.mockResolvedValue(current({ routine: routine({ state: { status: "OUTDATED", reasons: [explained("PROFILE_CHANGED", "Your answers have changed.")] } }) }));
    renderWithClient(<RoutineView />);
    expect(await screen.findByText("There may be a better routine for you")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change product/ })).toBeNull();
  });

  it("adds the products to the cart once each and reports every outcome", async () => {
    const cart = { id: "c", items: [] };
    service.addRoutineToCart.mockResolvedValue({ items: [{ productId: "a", outcome: "ADDED" }, { productId: "b", outcome: "OUT_OF_STOCK" }], cart });
    const { client } = renderWithClient(<RoutineView />);
    await click("Add 2 products to cart"); // the wash is used twice and the cream is owned
    expect(await screen.findByText("1 added to your cart")).toBeTruthy();
    expect(screen.getByText("1 out of stock")).toBeTruthy();
    expect(client.getQueryData(queryKeys.customer.cart())).toEqual(cart);
  });

  it("is available in Arabic, right to left", async () => {
    renderWithClient(<RoutineView />);
    await click("العربية");
    const heading = await screen.findByRole("heading", { level: 1, name: "روتين العناية ببشرتي" });
    expect(heading.closest("[dir]")?.getAttribute("dir")).toBe("rtl");
    expect(screen.getAllByText("Test wash ع")).toHaveLength(2);
    expect(await region("الروتين الصباحي")).toBeTruthy();
    fireEvent.click(await button(/^تغيير المنتج: Serum ع/));
    expect((await screen.findByRole("dialog")).querySelector("[dir=rtl]")).toBeTruthy();
  });

  it("offers another try when loading fails", async () => {
    service.getCurrentRoutine.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<RoutineView />);
    expect(await screen.findByText("Your routine didn't load")).toBeTruthy();
    await click(/try again/i);
    expect(await region("Morning routine")).toBeTruthy();
  });
});

describe("changing a product", () => {
  it("uses the chosen product for both halves of the day", async () => {
    service.getAlternatives.mockResolvedValue([alternative()]);
    service.replaceStep.mockResolvedValue(routine({ id: "r-2" }));
    renderWithClient(<RoutineView />);
    await click("Change product: Cleanser, Morning routine");
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Similar product")).toBeTruthy();
    expect(dialog.getByText("Products to buy together: 130 SAR")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Use in the morning and evening: Other wash" }));
    expect(await screen.findByText("Your routine was updated.")).toBeTruthy();
    expect(service.replaceStep).toHaveBeenCalledWith("r-1", "s-wash", { expectedVersion: 3, productId: "p-wash2", applyTo: "SAME_PRODUCT" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["ALTERNATIVE_NOT_AVAILABLE", /no longer fits your routine/],
    ["STALE_VERSION", /changed somewhere else/],
  ])("stays open and explains %s", async (reason, text) => {
    service.getAlternatives.mockResolvedValue([alternative()]);
    service.replaceStep.mockRejectedValue(conflict(reason));
    renderWithClient(<RoutineView />);
    await click("Change product: Cleanser, Morning routine");
    await click("Use for this step: Other wash");
    expect(await screen.findByText(text)).toBeTruthy();
    expect(service.getCurrentRoutine.mock.calls.length).toBeGreaterThan(1);
  });

  it("says when there is nothing else", async () => {
    service.getAlternatives.mockResolvedValue([]);
    renderWithClient(<RoutineView />);
    await click("Change product: Moisturizer, Evening routine");
    expect(await screen.findByText(/No other checked product/)).toBeTruthy();
    fireEvent.click(await button("Close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("times and reminders", () => {
  it("needs a time and a time zone for reminders and keeps within the approved days", async () => {
    service.saveSchedule.mockImplementation(async (_id, input) => routine({ version: 4, schedule: { ...input } }));
    renderWithClient(<RoutineView />);
    const panel = await region("Times and reminders");
    const reminders = panel.getByRole("checkbox", { name: "Remind me at these times" }) as HTMLInputElement;
    expect(reminders.checked).toBe(false);
    expect(reminders.disabled).toBe(true);
    fireEvent.change(panel.getByLabelText("Morning time"), { target: { value: "07:30" } });
    fireEvent.change(panel.getByLabelText("Time zone"), { target: { value: "Asia/Riyadh" } });
    fireEvent.click(reminders);
    const day = (name: string) => within(panel.getByRole("group", { name: "Days for Test serum" })).getByRole("checkbox", { name }) as HTMLInputElement;
    fireEvent.click(day("Thursday"));
    fireEvent.click(day("Monday"));
    expect(day("Sunday").disabled).toBe(true); // two a week at most
    fireEvent.click(panel.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Your times were saved.")).toBeTruthy();
    expect(service.saveSchedule).toHaveBeenCalledWith("r-1", { expectedVersion: 3, morningTime: "07:30", eveningTime: null, timezone: "Asia/Riyadh", remindersEnabled: true, steps: [{ stepId: "s-serum", days: [1, 4] }] });
  });
});

describe("earlier routines", () => {
  const items = [{ id: "r-1", isActive: true, status: "PARTIAL", createdAt: "2026-12-20T10:00:00.000Z", stepCount: 4 }, { id: "r-0", isActive: false, status: "COMPLETE", createdAt: "2026-11-02T10:00:00.000Z", stepCount: 3 }];
  const old = routine({ id: "r-0", version: 5, isActive: false, state: { status: "ARCHIVED", reasons: [] }, createdAt: "2026-11-02T10:00:00.000Z" });

  it("shows one as it was, without a way to change or buy it, and can use it again", async () => {
    service.getRoutines.mockResolvedValue(items);
    service.getRoutine.mockResolvedValue(old);
    service.activateRoutine.mockRejectedValueOnce(conflict("ROUTINE_OUTDATED")).mockResolvedValue(routine({ id: "r-0" }));
    renderWithClient(<RoutineView />);
    await click(/^Open the routine from 2 Nov 2026, \d\d:\d\d$/);
    expect(await screen.findByText(/This is an earlier routine/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Change product|to cart/ })).toBeNull();
    await click("Use this routine again");
    expect(await screen.findByText(/answers have changed since/)).toBeTruthy();
    await click("Use this routine again");
    expect(await screen.findByText("This routine is in use again.")).toBeTruthy();
    expect(service.activateRoutine).toHaveBeenLastCalledWith("r-0", 5);
  });

  it("deletes one only after a confirmation", async () => {
    service.deleteRoutine.mockResolvedValue(undefined);
    renderWithClient(<RoutineView />);
    await click("Delete this routine");
    expect(service.deleteRoutine).not.toHaveBeenCalled();
    service.getCurrentRoutine.mockResolvedValue(none);
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("The routine was deleted.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Test cream")).toBeNull());
    expect(service.deleteRoutine.mock.calls[0]![0]).toBe("r-1");
  });
});
