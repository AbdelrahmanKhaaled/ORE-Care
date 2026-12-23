import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { cartCoupon, cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { address, deliveryCities, orderDetail, preview, workAddress } from "@/test/checkout-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";
import type { OrderDetail } from "@/types/order";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/checkout" }));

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

const addressService = { getAddresses: vi.fn(), createAddress: vi.fn(), updateAddress: vi.fn(), getDeliveryAreas: vi.fn() };
vi.mock("@/services/address.service", () => addressService);

const orderService = { previewOrder: vi.fn(), placeOrder: vi.fn(), getOrder: vi.fn() };
vi.mock("@/services/order.service", () => orderService);

const { CheckoutView } = await import("@/features/checkout/components/checkout-view");
const { CartIndicator } = await import("@/components/layout/cart-indicator");

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderCheckout() {
  return renderWithClient(
    <>
      <CartIndicator />
      <main>
        <CheckoutView />
      </main>
    </>,
  );
}

const main = () => within(screen.getByRole("main"));
const summary = () => within(screen.getByRole("region", { name: "Order summary" }));
const continueButton = () => summary().getByRole("button", { name: /Continue/ });
const placeButton = () => summary().getByRole("button", { name: /Place order/ });

async function goToReview() {
  renderCheckout();
  await main().findByRole("radio", { name: /^Home/ });
  fireEvent.click(continueButton());
  await main().findByRole("heading", { name: "Products" });
}

beforeEach(() => {
  router.push.mockReset();
  router.replace.mockReset();
  [cartService, addressService, orderService].forEach((service) => Object.values(service).forEach((fn) => fn.mockReset()));
  cartService.getCart.mockResolvedValue(cartOf([cartItem(), serum()]));
  addressService.getAddresses.mockResolvedValue([address(), workAddress()]);
  addressService.getDeliveryAreas.mockResolvedValue(deliveryCities);
  orderService.previewOrder.mockResolvedValue(preview());
  orderService.placeOrder.mockResolvedValue(orderDetail());
  useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
});

afterEach(cleanup);

describe("Pickup checkout", () => {
  it("allows pickup without an address and leaves branch selection to staff", async () => {
    addressService.getAddresses.mockResolvedValue([]);
    orderService.previewOrder.mockResolvedValue(preview({ fulfillmentType: "PICKUP", deliveryAddress: null }));
    renderCheckout();
    const pickup = await main().findByRole("radio", { name: "Pickup" });
    fireEvent.click(pickup);
    expect(main().getByText(/Our team will select your collection branch/)).toBeTruthy();
    fireEvent.click(continueButton());
    await main().findByRole("heading", { name: "Products" });
    expect(orderService.previewOrder).toHaveBeenCalledWith(undefined, 0, "PICKUP");
    expect(main().queryByRole("heading", { name: "Delivery address" })).toBeNull();
    expect(main().queryByRole("combobox")).toBeNull();
    fireEvent.click(placeButton());
    await waitFor(() => expect(orderService.placeOrder).toHaveBeenCalledWith({ fulfillmentType: "PICKUP", notes: undefined, couponCode: null }));
  });

  it("restores address validation when switching from pickup to delivery", async () => {
    addressService.getAddresses.mockResolvedValue([]);
    renderCheckout();
    fireEvent.click(await main().findByRole("radio", { name: "Pickup" }));
    fireEvent.click(main().getByRole("radio", { name: "Delivery" }));
    await waitFor(() => expect((continueButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(continueButton());
    expect(await main().findByText("Choose a delivery address or add a new one to continue.")).toBeTruthy();
    expect(orderService.placeOrder).not.toHaveBeenCalled();
  });
});

describe("CheckoutView cart gates", () => {
  it("shows a skeleton, then the address step", async () => {
    renderCheckout();
    expect(screen.getByRole("status", { name: "Loading checkout" })).toBeTruthy();
    expect(await main().findByRole("heading", { level: 1, name: "Delivery address" })).toBeTruthy();
    expect(main().getByRole("list", { name: "Checkout progress" })).toBeTruthy();
  });

  it("shows the empty state when the cart is empty", async () => {
    cartService.getCart.mockResolvedValue(cartOf([]));
    renderCheckout();
    expect(await main().findByRole("heading", { name: "Your cart is empty" })).toBeTruthy();
    expect(main().getByRole("link", { name: "Explore products" }).getAttribute("href")).toBe("/categories");
    expect(addressService.getAddresses).not.toHaveBeenCalled();
  });

  it("offers a retry when the cart fails to load", async () => {
    cartService.getCart.mockRejectedValueOnce(new ApiError("down", 500));
    renderCheckout();
    expect(await main().findByRole("heading", { name: "Checkout didn't load" })).toBeTruthy();
    fireEvent.click(main().getByRole("button", { name: "Try again" }));
    expect(await main().findByRole("heading", { level: 1, name: "Delivery address" })).toBeTruthy();
  });

  it("blocks checkout when cart items are unavailable", async () => {
    cartService.getCart.mockResolvedValue(cartOf([cartItem({ isAvailable: false, unavailableReason: "OUT_OF_STOCK" })]));
    renderCheckout();
    expect(await main().findByText("Some items need your attention")).toBeTruthy();
    expect(main().getByRole("link", { name: "Review your cart" }).getAttribute("href")).toBe("/cart");
    await main().findByRole("radio", { name: /^Home/ });
    expect((continueButton() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("CheckoutView address step", () => {
  it("preselects the default address and lets the customer pick another", async () => {
    renderCheckout();
    const home = (await main().findByRole("radio", { name: /^Home/ })) as HTMLInputElement;
    const work = main().getByRole("radio", { name: /^Work/ }) as HTMLInputElement;
    expect(home.checked).toBe(true);
    fireEvent.click(work);
    expect(work.checked).toBe(true);
    expect(home.checked).toBe(false);

    fireEvent.click(continueButton());
    await waitFor(() => expect(orderService.previewOrder).toHaveBeenCalledWith("addr-2", 0));
  });

  it("does not let an undeliverable address be chosen", async () => {
    addressService.getAddresses.mockResolvedValue([
      address({ area: { id: "x", name: "Far", cityId: "c", cityName: "Aswan", isDeliverable: false } }),
    ]);
    renderCheckout();
    const radio = (await main().findByRole("radio", { name: /^Home/ })) as HTMLInputElement;
    expect(radio.disabled).toBe(true);
    expect(main().getByText("We don't deliver to this area right now.")).toBeTruthy();
    fireEvent.click(continueButton());
    expect(await main().findByText("Choose a delivery address or add a new one to continue.")).toBeTruthy();
    expect(orderService.previewOrder).not.toHaveBeenCalled();
  });

  it("offers a retry when addresses fail to load", async () => {
    addressService.getAddresses.mockRejectedValueOnce(new ApiError("down", 500));
    renderCheckout();
    expect(await main().findByRole("heading", { name: "Your addresses didn't load" })).toBeTruthy();
    fireEvent.click(main().getByRole("button", { name: "Try again" }));
    expect(await main().findByRole("radio", { name: /^Home/ })).toBeTruthy();
  });

  it("validates and creates a first address, then selects it", async () => {
    addressService.getAddresses.mockResolvedValue([]);
    const created = address({ id: "addr-new", label: "Home", isDefault: false });
    addressService.createAddress.mockResolvedValue(created);
    renderCheckout();

    expect(await main().findByText("No saved addresses yet")).toBeTruthy();
    fireEvent.click(main().getByRole("button", { name: "Add new address" }));
    const form = within(await main().findByRole("form", { name: "Add a new address" }));
    expect((form.getByLabelText("Recipient name") as HTMLInputElement).value).toBe("Nour Hassan");
    await form.findByLabelText("City");

    fireEvent.click(form.getByRole("button", { name: "Save address" }));
    expect(await form.findByText("Enter the street (at least 2 characters)")).toBeTruthy();
    expect(form.getByLabelText("City").getAttribute("aria-invalid")).toBe("true");
    expect(form.getByLabelText("Area").getAttribute("aria-invalid")).toBe("true");
    expect(form.getByLabelText("Street address").getAttribute("aria-invalid")).toBe("true");
    expect(addressService.createAddress).not.toHaveBeenCalled();

    fireEvent.change(form.getByLabelText("City"), { target: { value: "Riyadh" } });
    fireEvent.change(form.getByLabelText("Area"), { target: { value: "Al Olaya" } });
    fireEvent.change(form.getByLabelText("Street address"), { target: { value: "Abbas El Akkad" } });
    fireEvent.change(form.getByLabelText("Building"), { target: { value: "15" } });
    expect(form.getByLabelText("Short Address (SPL)").getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(form.getByLabelText("Short Address (SPL)"), { target: { value: "abcd1234" } });
    addressService.getAddresses.mockResolvedValue([created]);
    fireEvent.click(form.getByRole("button", { name: "Save address" }));

    await waitFor(() =>
      expect(addressService.createAddress).toHaveBeenCalledWith(
        expect.objectContaining({
          cityName: "Riyadh",
          areaName: "Al Olaya",
          recipientPhone: "+201000000011",
          street: "Abbas El Akkad",
          shortAddress: "ABCD1234",
          floor: null,
        }),
      ),
    );
    expect(addressService.createAddress.mock.calls[0]?.[0]).not.toHaveProperty("areaId");
    const radio = (await main().findByRole("radio", { name: /^Home/ })) as HTMLInputElement;
    expect(radio.checked).toBe(true);
  });

  it("shows backend field errors when saving fails", async () => {
    addressService.updateAddress.mockRejectedValue(
      new ApiError("Validation failed", 422, "VALIDATION_ERROR", [{ path: "body.building", message: "Building is too long" }]),
    );
    renderCheckout();
    fireEvent.click(await main().findByRole("button", { name: "Edit Home address" }));
    const form = within(await main().findByRole("form", { name: "Edit address" }));
    await form.findByLabelText("City");
    expect((form.getByLabelText("City") as HTMLInputElement).value).toBe("Cairo");
    fireEvent.click(form.getByRole("button", { name: "Save changes" }));
    expect(await form.findByText("Building is too long")).toBeTruthy();
    expect(addressService.updateAddress).toHaveBeenCalledWith(
      "addr-1",
      expect.objectContaining({ cityName: "Cairo", areaName: "Nasr City" }),
    );
  });
});

describe("CheckoutView review", () => {
  it("shows the backend's items, address, payment and totals", async () => {
    await goToReview();
    expect(orderService.previewOrder).toHaveBeenCalledWith("addr-1", 0);
    expect(main().getByRole("heading", { level: 1, name: "Review your order" })).toBeTruthy();
    expect(main().getByText("Hydrating Cleanser")).toBeTruthy();
    expect(main().getByText("Qty: 2")).toBeTruthy();
    expect(main().getByText("236 ml • SKU CRV-HYD-236")).toBeTruthy();
    expect(main().getByText("Home delivery")).toBeTruthy();
    expect(main().getByText("Abbas El Akkad, Building 15, Floor 3, Apt 7")).toBeTruthy();

    expect(summary().getByText("Subtotal (3 items)")).toBeTruthy();
    expect(summary().getByText("Shipping")).toBeTruthy();
    expect(summary().getByText("Shipping").nextElementSibling?.textContent).toMatch(/^0(\.00)? SAR$/);
    expect(summary().queryByText(/calculated after|address confirmation/i)).toBeNull();
    expect(summary().queryByText("Free")).toBeNull();
    expect(summary().queryByText("Product discounts")).toBeNull();
    expect(summary().queryByText("Loyalty discount")).toBeNull();
    expect(summary().getByText("Grand total")).toBeTruthy();
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,210 SAR");
    expect(placeButton().textContent).toContain("Place order — 1,210 SAR");

    const cod = main().getByRole("radio", { name: /Cash on delivery/ }) as HTMLInputElement;
    expect(cod.checked).toBe(true);
  });

  it("shows a coupon discount and a delivery fee when the backend applies them", async () => {
    orderService.previewOrder.mockResolvedValue(
      preview({
        discountAmount: 100,
        deliveryFee: 50,
        totalAmount: 1160,
        coupon: { code: "SAVE100", discountType: "FIXED_AMOUNT", discountAmount: 100, deliveryDiscountAmount: 0 },
      }),
    );
    await goToReview();
    expect(summary().getByText("Coupon (SAVE100)")).toBeTruthy();
    expect(summary().getByText("−100 SAR")).toBeTruthy();
    expect(summary().getByText("50 SAR")).toBeTruthy();
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,160 SAR");
  });

  it("returns to the address step from Change", async () => {
    await goToReview();
    fireEvent.click(main().getByRole("button", { name: "Change delivery address" }));
    expect(await main().findByRole("heading", { level: 1, name: "Delivery address" })).toBeTruthy();
  });

  it("sends the customer to the cart when pricing finds stock problems", async () => {
    orderService.previewOrder.mockRejectedValue(
      new ApiError("Some items are unavailable", 409, "CONFLICT", [], { items: [{ reason: "INSUFFICIENT_STOCK" }] }),
    );
    renderCheckout();
    await main().findByRole("radio", { name: /^Home/ });
    fireEvent.click(continueButton());
    expect(await main().findByText("Your cart needs attention")).toBeTruthy();
    expect(main().getByRole("link", { name: "Review cart" }).getAttribute("href")).toBe("/cart");
    expect((placeButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers a retry when pricing fails on the server", async () => {
    orderService.previewOrder.mockRejectedValue(new ApiError("down", 500));
    renderCheckout();
    await main().findByRole("radio", { name: /^Home/ });
    fireEvent.click(continueButton());
    expect(await main().findByRole("heading", { name: "We couldn't calculate your order" }, { timeout: 4000 })).toBeTruthy();
    orderService.previewOrder.mockResolvedValue(preview());
    fireEvent.click(main().getByRole("button", { name: "Try again" }));
    expect(await main().findByRole("heading", { name: "Products" })).toBeTruthy();
  });
});

describe("CheckoutView loyalty points", () => {
  const quote = { availablePoints: 1250, maxRedeemablePoints: 1250, pointsApplied: 0, discountAmount: 0, pointValue: 0.1, pointsToEarn: 242 };

  /** The backend's pricing: points are applied only when requested, 10 points = 1 SAR. */
  const pricedWithPoints = async (_addressId: string, points = 0) =>
    preview({
      loyaltyDiscountAmount: points / 10,
      totalAmount: 1210 - points / 10,
      loyalty: { ...quote, pointsApplied: points, discountAmount: points / 10 },
    });

  const useLoyalty = () => main().getByRole("checkbox", { name: "Use my loyalty points" }) as HTMLInputElement;
  const loyaltySection = () => within(main().getByRole("region", { name: "Loyalty Points" }));

  beforeEach(() => {
    orderService.previewOrder.mockImplementation(pricedWithPoints);
  });

  it("shows the balance, its value and the points this order earns", async () => {
    await goToReview();
    expect(loyaltySection().getByTestId("loyalty-available").textContent).toBe("1,250 points");
    expect(loyaltySection().getByText("125 SAR")).toBeTruthy();
    expect(loyaltySection().getByText("You'll earn 242 points when this order is delivered.")).toBeTruthy();
    expect(useLoyalty().checked).toBe(false);
    expect(loyaltySection().queryByText("Points to use")).toBeNull();
  });

  it("offers no opt-in without points", async () => {
    orderService.previewOrder.mockResolvedValue(preview());
    await goToReview();
    expect(loyaltySection().getByTestId("loyalty-available").textContent).toBe("0 points");
    expect(main().queryByRole("checkbox", { name: "Use my loyalty points" })).toBeNull();
  });

  it("prices the order again with the points and spends them when the order is placed", async () => {
    await goToReview();
    fireEvent.click(useLoyalty());

    await waitFor(() => expect(orderService.previewOrder).toHaveBeenLastCalledWith("addr-1", 1250));
    expect(await summary().findByText("Loyalty discount")).toBeTruthy();
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,085 SAR");
    expect(loyaltySection().getByText("Points to use").nextSibling?.textContent).toBe("1,250 points");
    expect(loyaltySection().getByText("Points discount").nextSibling?.textContent).toBe("−125 SAR");
    expect(placeButton().textContent).toContain("Place order — 1,085 SAR");

    fireEvent.click(placeButton());
    await waitFor(() =>
      expect(orderService.placeOrder).toHaveBeenCalledWith({ addressId: "addr-1", notes: undefined, loyaltyPoints: 1250, couponCode: null }),
    );
  });

  it("removes the points when the customer unticks the box", async () => {
    await goToReview();
    fireEvent.click(useLoyalty());
    expect(await summary().findByText("Loyalty discount")).toBeTruthy();

    fireEvent.click(useLoyalty());
    await waitFor(() => expect(summary().queryByText("Loyalty discount")).toBeNull());
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,210 SAR");

    fireEvent.click(placeButton());
    await waitFor(() => expect(orderService.placeOrder).toHaveBeenCalledWith({ addressId: "addr-1", notes: undefined, couponCode: null }));
  });

  it("drops the points and explains when the balance changed before pricing", async () => {
    orderService.previewOrder.mockImplementation(async (addressId: string, points = 0) => {
      if (points > 0) {
        throw new ApiError("Not enough points", 409, "CONFLICT", [], { reason: "LOYALTY_POINTS_UNAVAILABLE" });
      }
      return pricedWithPoints(addressId);
    });
    await goToReview();
    fireEvent.click(useLoyalty());

    expect(await loyaltySection().findByText(/Your points balance changed/)).toBeTruthy();
    expect(useLoyalty().checked).toBe(false);
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,210 SAR");
  });

  it("drops the points and keeps the order retryable when the balance was spent elsewhere", async () => {
    orderService.placeOrder.mockRejectedValueOnce(
      new ApiError("Not enough points", 409, "CONFLICT", [], { reason: "INSUFFICIENT_LOYALTY_POINTS" }),
    );
    await goToReview();
    fireEvent.click(useLoyalty());
    expect(await summary().findByText("Loyalty discount")).toBeTruthy();

    fireEvent.click(placeButton());
    expect(await main().findByText(/Your points balance changed/)).toBeTruthy();
    await waitFor(() => expect(summary().queryByText("Loyalty discount")).toBeNull());
    expect(useLoyalty().checked).toBe(false);
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(placeButton());
    await waitFor(() => expect(orderService.placeOrder).toHaveBeenLastCalledWith({ addressId: "addr-1", notes: undefined, couponCode: null }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/checkout/success/order-1"));
  });
});

describe("CheckoutView place order", () => {
  it("re-checks the cart, places the order once, empties the badge and opens the success page", async () => {
    await goToReview();
    fireEvent.change(main().getByLabelText("Delivery notes (optional)"), { target: { value: "  Call on arrival  " } });
    const cartCalls = cartService.getCart.mock.calls.length;
    orderService.placeOrder.mockImplementation(async () => {
      cartService.getCart.mockResolvedValue(cartOf([]));
      return orderDetail();
    });

    fireEvent.click(placeButton());

    await waitFor(() => expect(orderService.placeOrder).toHaveBeenCalledWith({ addressId: "addr-1", notes: "Call on arrival", couponCode: null }));
    expect(cartService.getCart.mock.calls.length).toBeGreaterThan(cartCalls);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/checkout/success/order-1"));
    expect(screen.getAllByRole("link", { name: "Cart, 0 items" }).length).toBeGreaterThan(0);
  });

  it("ignores repeated clicks while the order is being placed", async () => {
    const pending = deferred<OrderDetail>();
    orderService.placeOrder.mockReturnValue(pending.promise);
    await goToReview();

    fireEvent.click(placeButton());
    await waitFor(() => expect(orderService.placeOrder).toHaveBeenCalledTimes(1));
    fireEvent.click(placeButton());
    fireEvent.click(placeButton());
    expect(placeButton().getAttribute("aria-disabled")).toBe("true");
    expect(orderService.placeOrder).toHaveBeenCalledTimes(1);

    pending.resolve(orderDetail());
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(orderService.placeOrder).toHaveBeenCalledTimes(1);
  });

  it("explains stock failures, refreshes the cart and allows another attempt", async () => {
    orderService.placeOrder.mockRejectedValueOnce(
      new ApiError("Insufficient stock", 409, "CONFLICT", [], { items: [{ reason: "INSUFFICIENT_STOCK" }] }),
    );
    await goToReview();
    const before = cartService.getCart.mock.calls.length;
    fireEvent.click(placeButton());

    expect(await main().findByText(/Some items no longer have enough stock/)).toBeTruthy();
    expect(main().getByRole("link", { name: "Go to cart" }).getAttribute("href")).toBe("/cart");
    await waitFor(() => expect(cartService.getCart.mock.calls.length).toBeGreaterThan(before + 1));
    expect(router.replace).not.toHaveBeenCalled();
    expect(placeButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("stops before ordering when the cart changed since it was priced", async () => {
    await goToReview();
    cartService.getCart.mockResolvedValue(cartOf([cartItem({ quantity: 3 }), serum()]));
    fireEvent.click(placeButton());
    expect(await main().findByText("Your cart changed. Check the updated total, then place your order.")).toBeTruthy();
    expect(orderService.placeOrder).not.toHaveBeenCalled();
    await waitFor(() => expect(orderService.previewOrder).toHaveBeenCalledTimes(2));
  });

  it("stops before ordering when the cart was emptied elsewhere", async () => {
    await goToReview();
    cartService.getCart.mockResolvedValue(cartOf([]));
    fireEvent.click(placeButton());
    expect(await main().findByRole("heading", { name: "Your cart is empty" })).toBeTruthy();
    expect(orderService.placeOrder).not.toHaveBeenCalled();
  });

  it("sends the customer back to choose an address when it is no longer deliverable", async () => {
    orderService.placeOrder.mockRejectedValueOnce(new ApiError("Selected address is not available for delivery", 400));
    await goToReview();
    fireEvent.click(placeButton());
    expect(await main().findByRole("heading", { level: 1, name: "Delivery address" })).toBeTruthy();
    expect(main().getByText("We can't deliver to this address right now. Choose or add another address.")).toBeTruthy();
  });

  it.each([
    [new ApiError("Internal error", 500), "We couldn't place your order right now. Please try again in a moment."],
    [new ApiError("Network Error", 0), "We couldn't reach ORÈ CARE. Check your connection and try again."],
    [new ApiError("Invalid", 422, "VALIDATION_ERROR", [{ path: "body.notes", message: "Notes cannot exceed 500 characters" }]), "Notes cannot exceed 500 characters"],
  ])("shows an error and keeps the order retryable (%s)", async (error, message) => {
    orderService.placeOrder.mockRejectedValueOnce(error);
    await goToReview();
    fireEvent.click(placeButton());
    expect(await main().findByText(message)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(placeButton());
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/checkout/success/order-1"));
    expect(orderService.placeOrder).toHaveBeenCalledTimes(2);
  });
});

describe("CheckoutView coupons", () => {
  const coupon = cartCoupon({ code: "SAVE10", discountAmount: 121 });
  const couponPreview = (overrides = {}) =>
    preview({
      discountAmount: 121,
      totalAmount: 1089,
      coupon: { code: "SAVE10", discountType: "PERCENTAGE", discountAmount: 121, deliveryDiscountAmount: 0 },
      ...overrides,
    });

  beforeEach(() => {
    cartService.getCart.mockResolvedValue(cartOf([cartItem(), serum()], coupon));
    orderService.previewOrder.mockResolvedValue(couponPreview());
  });

  it("shows the coupon in the quote and confirms the same code when placing the order", async () => {
    await goToReview();
    expect(summary().getByTestId("checkout-coupon-discount").textContent).toContain("−121 SAR");
    expect(summary().getByTestId("checkout-total").textContent).toBe("1,089 SAR");
    expect(summary().getByTestId("coupon-applied").textContent).toContain("SAVE10");

    fireEvent.click(placeButton());
    await waitFor(() =>
      expect(orderService.placeOrder).toHaveBeenCalledWith({ addressId: "addr-1", notes: undefined, couponCode: "SAVE10" }),
    );
  });

  it("applies the coupon before loyalty points and sends both", async () => {
    orderService.previewOrder.mockImplementation(async (_addressId: string, points = 0) =>
      couponPreview({
        loyaltyDiscountAmount: points > 0 ? 100 : 0,
        totalAmount: points > 0 ? 989 : 1089,
        loyalty: {
          availablePoints: 1000,
          maxRedeemablePoints: 1000,
          pointsApplied: points,
          discountAmount: points > 0 ? 100 : 0,
          pointValue: 0.1,
          pointsToEarn: 217,
        },
      }),
    );
    await goToReview();
    fireEvent.click(main().getByRole("checkbox", { name: "Use my loyalty points" }));
    expect(await summary().findByText("Loyalty discount")).toBeTruthy();
    expect(summary().getByText("Coupon (SAVE10)")).toBeTruthy();
    expect(summary().getByTestId("checkout-total").textContent).toBe("989 SAR");

    fireEvent.click(placeButton());
    await waitFor(() =>
      expect(orderService.placeOrder).toHaveBeenCalledWith({
        addressId: "addr-1",
        notes: undefined,
        loyaltyPoints: 1000,
        couponCode: "SAVE10",
      }),
    );
  });

  it("explains a coupon that became invalid before pricing and lets the customer remove it", async () => {
    orderService.previewOrder.mockRejectedValue(
      new ApiError("Your coupon can no longer be used: This coupon has expired.", 409, "CONFLICT", [], { reason: "COUPON_EXPIRED" }),
    );
    const invalid = cartCoupon({ status: "INVALID", reason: "COUPON_EXPIRED", discountAmount: 0, message: "This coupon has expired." });
    renderCheckout();
    await main().findByRole("radio", { name: /^Home/ });
    cartService.getCart.mockResolvedValue(cartOf([cartItem(), serum()], invalid));
    fireEvent.click(continueButton());

    expect(await main().findByTestId("checkout-coupon-problem")).toBeTruthy();
    expect(main().getByText(/This coupon has expired\. Remove the coupon/)).toBeTruthy();
    expect(main().getByRole("link", { name: "Back to cart" }).getAttribute("href")).toBe("/cart");
    expect(await summary().findByTestId("coupon-invalid")).toBeTruthy();

    cartService.removeCoupon.mockResolvedValue(cartOf([cartItem(), serum()]));
    orderService.previewOrder.mockResolvedValue(preview());
    fireEvent.click(summary().getByRole("button", { name: "Remove coupon SAVE10" }));
    await waitFor(() => expect(summary().getByTestId("checkout-total").textContent).toBe("1,210 SAR"));
    expect(summary().queryByTestId("coupon-invalid")).toBeNull();
  });

  it("refreshes the cart and keeps the order retryable when the coupon changed while ordering", async () => {
    orderService.placeOrder.mockRejectedValueOnce(
      new ApiError("Coupon changed", 409, "CONFLICT", [], { reason: "COUPON_CHANGED", couponCode: null }),
    );
    await goToReview();
    const before = cartService.getCart.mock.calls.length;
    fireEvent.click(placeButton());

    expect(await main().findByText(/Your coupon changed while you were checking out/)).toBeTruthy();
    await waitFor(() => expect(cartService.getCart.mock.calls.length).toBeGreaterThan(before + 1));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("does not place the order when the fresh cart shows the coupon stopped applying", async () => {
    await goToReview();
    cartService.getCart.mockResolvedValue(
      cartOf([cartItem(), serum()], cartCoupon({ status: "INVALID", reason: "COUPON_INACTIVE", discountAmount: 0 })),
    );
    fireEvent.click(placeButton());
    expect(await main().findByText(/Your cart changed|Your coupon no longer applies/)).toBeTruthy();
    expect(orderService.placeOrder).not.toHaveBeenCalled();
  });
});
