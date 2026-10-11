import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { cartCoupon, cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { Cart } from "@/types/cart";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/cart" }));

const cartService = {
  getCart: vi.fn(),
  addCartItem: vi.fn(),
  updateCartItem: vi.fn(),
  removeCartItem: vi.fn(),
  clearCart: vi.fn(),
  applyCoupon: vi.fn(),
  removeCoupon: vi.fn(),
};
vi.mock("@/services/cart.service", () => cartService);

const { CartView } = await import("@/features/cart/components/cart-view");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const items = () => [cartItem(), serum()];
const summary = () => within(screen.getByRole("region", { name: "Order summary" }));
const codeInput = () => summary().getByLabelText("Coupon code") as HTMLInputElement;
const applyButton = () => summary().getByRole("button", { name: "Apply" });
const checkoutButton = () => summary().getByRole("button", { name: /Proceed to checkout/ }) as HTMLButtonElement;

async function renderCart() {
  renderWithClient(
    <main>
      <CartView />
    </main>,
  );
  await screen.findByRole("region", { name: "Order summary" });
}

function enter(code: string) {
  fireEvent.change(codeInput(), { target: { value: code } });
  fireEvent.click(applyButton());
}

const refusal = (reason: string, extra: Record<string, unknown> = {}) =>
  new ApiError("Refused", 409, "CONFLICT", [], { reason, ...extra });

beforeEach(() => {
  router.push.mockReset();
  Object.values(cartService).forEach((fn) => fn.mockReset());
  cartService.getCart.mockResolvedValue(cartOf(items()));
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
});

afterEach(cleanup);

describe("CouponForm apply", () => {
  it("applies a code, shows the discount and the server's new total", async () => {
    cartService.applyCoupon.mockResolvedValue(cartOf(items(), cartCoupon({ code: "SAVE10", discountAmount: 121 })));
    await renderCart();
    expect(summary().getByTestId("cart-total").textContent).toBe("1,210 SAR");

    enter("  save10 ");

    await waitFor(() => expect(cartService.applyCoupon).toHaveBeenCalledWith("SAVE10"));
    expect((await summary().findByTestId("coupon-applied")).textContent).toContain("SAVE10");
    expect(summary().getByText(/10% off · you save 121 SAR/)).toBeTruthy();
    expect(summary().getByTestId("cart-coupon-discount").textContent).toContain("−121 SAR");
    expect(summary().getByTestId("cart-total").textContent).toBe("1,089 SAR");
    expect(screen.getByText("Coupon SAVE10 applied. You save 121 SAR.")).toBeTruthy();
  });

  it("shows a loading state and ignores repeated submits while applying", async () => {
    const pending = deferred<Cart>();
    cartService.applyCoupon.mockReturnValue(pending.promise);
    await renderCart();

    enter("SAVE10");
    await waitFor(() => expect(applyButton().getAttribute("aria-busy")).toBe("true"));
    expect(codeInput().readOnly).toBe(true);
    fireEvent.submit(codeInput().form!);
    expect(cartService.applyCoupon).toHaveBeenCalledTimes(1);

    pending.resolve(cartOf(items(), cartCoupon()));
    expect(await summary().findByTestId("coupon-applied")).toBeTruthy();
  });

  it("asks for a code instead of sending an empty one", async () => {
    await renderCart();
    enter("   ");
    expect(summary().getByTestId("coupon-error").textContent).toContain("Enter a coupon code.");
    expect(codeInput().getAttribute("aria-invalid")).toBe("true");
    expect(cartService.applyCoupon).not.toHaveBeenCalled();
  });

  it("describes free delivery coupons", async () => {
    cartService.applyCoupon.mockResolvedValue(
      cartOf(items(), cartCoupon({ code: "SHIPFREE", discountType: "FREE_DELIVERY", discountValue: 0, discountAmount: 0, freeDelivery: true })),
    );
    await renderCart();
    enter("SHIPFREE");
    expect((await summary().findByTestId("coupon-applied")).textContent).toContain("Free delivery · applied to delivery at checkout");
    expect(summary().getByText("Free with coupon")).toBeTruthy();
    expect(summary().getByTestId("cart-total").textContent).toBe("1,210 SAR");
  });
});

describe("CouponForm refusals", () => {
  it.each([
    ["COUPON_NOT_FOUND", "This coupon code is not valid. Check the spelling and try again."],
    ["COUPON_EXPIRED", "This coupon has expired. Remove it or try a different code."],
    ["COUPON_INACTIVE", "This coupon is no longer active. Remove it or try a different code."],
    ["COUPON_NOT_STARTED", "This coupon is not active yet."],
    ["COUPON_USAGE_LIMIT_REACHED", "This coupon has reached its usage limit."],
    ["COUPON_PER_USER_LIMIT_REACHED", "You've already used this coupon the maximum number of times."],
  ])("explains %s next to the field and keeps the total", async (reason, message) => {
    cartService.applyCoupon.mockRejectedValue(refusal(reason));
    await renderCart();
    enter("BADCODE");
    expect((await summary().findByTestId("coupon-error")).textContent).toContain(message);
    expect(codeInput().getAttribute("aria-invalid")).toBe("true");
    expect(codeInput().value).toBe("BADCODE");
    expect(summary().getByTestId("cart-total").textContent).toBe("1,210 SAR");
  });

  it("tells the customer how much more to add for a minimum order", async () => {
    cartService.applyCoupon.mockRejectedValue(refusal("COUPON_MIN_ORDER_NOT_MET", { minOrderAmount: 1500, shortfallAmount: 290 }));
    await renderCart();
    enter("BIG300");
    expect((await summary().findByTestId("coupon-error")).textContent).toBe(
      "This coupon needs a minimum order of 1,500 SAR. Add 290 SAR more to use it.",
    );
  });

  it("clears the error once the customer edits the code", async () => {
    cartService.applyCoupon.mockRejectedValue(refusal("COUPON_NOT_FOUND"));
    await renderCart();
    enter("TYPO");
    await summary().findByTestId("coupon-error");
    fireEvent.change(codeInput(), { target: { value: "TYPO2" } });
    expect(summary().queryByTestId("coupon-error")).toBeNull();
  });

  it("explains rate limiting with the wait time", async () => {
    cartService.applyCoupon.mockRejectedValue(
      new ApiError("Too many", 429, "TOO_MANY_REQUESTS", [], { reason: "COUPON_ATTEMPTS_EXCEEDED", retryAfterSeconds: 600 }),
    );
    await renderCart();
    enter("GUESS");
    const alert = await summary().findByRole("alert");
    expect(alert.textContent).toContain("Too many coupon attempts.");
    expect(alert.textContent).toContain("Please wait 10 min and try again.");
  });

  it("explains a network failure and lets the customer retry", async () => {
    cartService.applyCoupon.mockRejectedValueOnce(new ApiError("Network Error", 0));
    cartService.applyCoupon.mockResolvedValueOnce(cartOf(items(), cartCoupon()));
    await renderCart();
    enter("SAVE10");
    expect((await summary().findByRole("alert")).textContent).toContain("Check your connection and try again.");
    fireEvent.click(applyButton());
    expect(await summary().findByTestId("coupon-applied")).toBeTruthy();
    expect(summary().queryByRole("alert")).toBeNull();
  });
});

describe("CouponForm attached coupon", () => {
  it("removes the coupon and restores the total", async () => {
    cartService.getCart.mockResolvedValue(cartOf(items(), cartCoupon()));
    cartService.removeCoupon.mockResolvedValue(cartOf(items()));
    await renderCart();

    fireEvent.click(await summary().findByRole("button", { name: "Remove coupon SAVE10" }));
    expect(await summary().findByLabelText("Coupon code")).toBeTruthy();
    expect(summary().getByTestId("cart-total").textContent).toBe("1,210 SAR");
    expect(screen.getByText("Coupon removed.")).toBeTruthy();
  });

  it("keeps the coupon and explains when removing fails", async () => {
    cartService.getCart.mockResolvedValue(cartOf(items(), cartCoupon()));
    cartService.removeCoupon.mockRejectedValue(new ApiError("Network Error", 0));
    await renderCart();

    fireEvent.click(await summary().findByRole("button", { name: "Remove coupon SAVE10" }));
    expect((await summary().findByRole("alert")).textContent).toContain("try removing the coupon again");
    expect(summary().getByTestId("coupon-applied")).toBeTruthy();
  });

  it.each([
    [cartCoupon({ status: "INVALID", reason: "COUPON_INACTIVE", discountAmount: 0 }), "SAVE10: This coupon is no longer active."],
    [cartCoupon({ status: "INVALID", reason: "COUPON_EXPIRED", discountAmount: 0 }), "SAVE10: This coupon has expired."],
    [
      cartCoupon({ status: "INVALID", reason: "COUPON_MIN_ORDER_NOT_MET", discountAmount: 0, minOrderAmount: 1500, shortfallAmount: 290 }),
      "SAVE10: This coupon needs a minimum order of 1,500 SAR.",
    ],
  ])("blocks checkout while an attached coupon no longer applies", async (coupon, title) => {
    cartService.getCart.mockResolvedValue(cartOf(items(), coupon));
    await renderCart();

    const invalid = await summary().findByTestId("coupon-invalid");
    expect(invalid.textContent).toContain(title);
    expect(summary().queryByTestId("cart-coupon-discount")).toBeNull();
    expect(summary().getByTestId("cart-total").textContent).toBe("1,210 SAR");
    expect(checkoutButton().disabled).toBe(true);
    expect(summary().getByText("Remove the coupon that no longer applies to continue.")).toBeTruthy();
  });

  it("stops at the cart when the coupon was disabled after it was applied", async () => {
    cartService.getCart.mockResolvedValue(cartOf(items(), cartCoupon()));
    await renderCart();

    await summary().findByTestId("coupon-applied");
    cartService.getCart.mockResolvedValue(cartOf(items(), cartCoupon({ status: "INVALID", reason: "COUPON_INACTIVE", discountAmount: 0 })));
    fireEvent.click(checkoutButton());
    expect(await screen.findByText("Your coupon no longer applies. Remove it to continue to checkout.")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    expect(await summary().findByTestId("coupon-invalid")).toBeTruthy();
  });
});
