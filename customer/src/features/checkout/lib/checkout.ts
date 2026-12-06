import { z } from "zod";

import { phoneSchema } from "@/features/auth/schemas/auth.schema";
import { isApiError } from "@/types/api-error";
import type { Address, AddressInput } from "@/types/address";
import type { Cart } from "@/types/cart";
import type { OrderAddress, PaymentMethod } from "@/types/order";

export const CHECKOUT_PATH = "/checkout";
export const successPath = (orderId: string) => `/checkout/success/${encodeURIComponent(orderId)}`;
export const NOTES_MAX_LENGTH = 500;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, { title: string; description: string }> = {
  CASH_ON_DELIVERY: { title: "Cash on delivery", description: "Pay in cash when your order arrives." },
};

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} can't be longer than ${max} characters`)
    .transform((value) => (value === "" ? null : value));

/** Typed place names; the backend reuses a matching city or area (ignoring case) or adds a new one. */
const placeName = (label: string) =>
  z
    .string()
    .transform((value) => value.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(2, `Enter the ${label.toLowerCase()} (at least 2 characters)`)
        .max(100, `${label} can't be longer than 100 characters`),
    );

/** Saudi National Address short address (SPL): 4 letters followed by 4 digits. */
export const SHORT_ADDRESS_PATTERN = /^[A-Z]{4}[0-9]{4}$/;

/** Limits mirror `createAddressSchema` (backend/src/modules/users/users.validation.ts). */
export const addressSchema = z.object({
  label: z.string().trim().min(1, "Give this address a name, e.g. Home").max(50, "Keep the name under 50 characters"),
  recipientName: z
    .string()
    .trim()
    .min(2, "Enter the recipient's name (at least 2 characters)")
    .max(120, "Name can't be longer than 120 characters"),
  recipientPhone: phoneSchema,
  cityName: placeName("City"),
  areaName: placeName("Area"),
  street: z.string().trim().min(2, "Enter the street (at least 2 characters)").max(150, "Street can't be longer than 150 characters"),
  building: z.string().trim().min(1, "Enter the building number or name").max(50, "Building can't be longer than 50 characters"),
  floor: optionalText(20, "Floor"),
  apartment: optionalText(20, "Apartment"),
  landmark: optionalText(255, "Landmark"),
  shortAddress: z
    .string()
    .trim()
    .min(1, "Enter the short address (SPL)")
    .transform((value) => value.toUpperCase())
    .refine((value) => SHORT_ADDRESS_PATTERN.test(value), "Short address must be 4 letters followed by 4 digits, e.g. ABCD1234"),
  isDefault: z.boolean(),
});

export type AddressFormValues = z.input<typeof addressSchema>;
export type AddressField = keyof AddressFormValues;

export function toAddressInput(parsed: z.output<typeof addressSchema>): AddressInput {
  return {
    label: parsed.label,
    recipientName: parsed.recipientName,
    recipientPhone: parsed.recipientPhone,
    cityName: parsed.cityName,
    areaName: parsed.areaName,
    street: parsed.street,
    building: parsed.building,
    floor: parsed.floor,
    apartment: parsed.apartment,
    landmark: parsed.landmark,
    shortAddress: parsed.shortAddress,
    isDefault: parsed.isDefault,
  };
}

export function addressFormValues(address: Address | null, defaults: { name?: string; phone?: string }): AddressFormValues {
  return {
    label: address?.label ?? "Home",
    recipientName: address?.recipientName ?? defaults.name ?? "",
    recipientPhone: address?.recipientPhone ?? defaults.phone ?? "",
    cityName: address?.area?.cityName ?? "",
    areaName: address?.area?.name ?? "",
    street: address?.street ?? "",
    building: address?.building ?? "",
    floor: address?.floor ?? "",
    apartment: address?.apartment ?? "",
    landmark: address?.landmark ?? "",
    shortAddress: address?.shortAddress ?? "",
    isDefault: address?.isDefault ?? false,
  };
}

/** "Street 9, Building 15, Floor 3, Apt 7" */
export function addressLine(address: Pick<Address, "street" | "building" | "floor" | "apartment">): string {
  return [
    address.street,
    `Building ${address.building}`,
    address.floor ? `Floor ${address.floor}` : null,
    address.apartment ? `Apt ${address.apartment}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

export function addressRegion(address: Address): string {
  return [address.area?.name, address.area?.cityName].filter(Boolean).join(", ");
}

export function orderAddressRegion(address: OrderAddress): string {
  return `${address.areaName}, ${address.cityName}`;
}

export function isDeliverable(address: Address): boolean {
  return address.area?.isDeliverable !== false;
}

/** The address the customer most likely wants: their default, else the first deliverable one. */
export function initialAddressId(addresses: Address[]): string | null {
  const deliverable = addresses.filter(isDeliverable);
  return (deliverable.find((address) => address.isDefault) ?? deliverable[0])?.id ?? null;
}

/** Changes whenever a line, quantity or the coupon changes, so dependent queries price the cart again. */
export function cartSignature(cart: Cart | undefined): string {
  if (!cart) return "";
  const lines = cart.items.map((item) => `${item.id}:${item.quantity}`).join("|");
  return cart.coupon ? `${lines}#${cart.coupon.code}:${cart.coupon.status}` : lines;
}

export type CheckoutProblem =
  | { kind: "coupon"; message: string }
  | { kind: "cart-items"; message: string }
  | { kind: "cart-changed"; message: string }
  | { kind: "cart-empty"; message: string }
  | { kind: "address"; message: string }
  | { kind: "loyalty"; message: string }
  | { kind: "validation"; message: string }
  | { kind: "server"; message: string };

/** Backend `loyalty.service.ts` refusals: more points than the balance or the amount payable allows. */
const LOYALTY_REASONS = new Set(["LOYALTY_POINTS_UNAVAILABLE", "INSUFFICIENT_LOYALTY_POINTS"]);

/** Maps preview and order failures (backend `orders.service.ts`) to what the customer should do next. */
export function checkoutProblem(error: unknown): CheckoutProblem {
  if (!isApiError(error)) {
    return { kind: "server", message: "We couldn't place your order. Please check your connection and try again." };
  }
  const details = error.details as { items?: { reason?: string }[]; reason?: string } | undefined;

  if (error.status === 409 && details?.reason === "CART_CHANGED") {
    return { kind: "cart-changed", message: "Your cart changed while the order was being placed. Review it and try again." };
  }
  if (error.status === 409 && details?.reason !== undefined && LOYALTY_REASONS.has(details.reason)) {
    return {
      kind: "loyalty",
      message: "Your points balance changed, so we removed the points from this order. Check the total and try again.",
    };
  }
  if (error.status === 409 && details?.reason === "COUPON_CHANGED") {
    return {
      kind: "coupon",
      message: "Your coupon changed while you were checking out. Review the updated total and try again.",
    };
  }
  if (error.status === 409 && typeof details?.reason === "string" && details.reason.startsWith("COUPON_")) {
    return { kind: "coupon", message: `${error.message} Remove the coupon or go back to your cart to continue.` };
  }
  if (error.status === 409) {
    const items = details?.items ?? [];
    const short = items.some((item) => item.reason === "INSUFFICIENT_STOCK");
    const gone = items.some((item) => item.reason === "UNAVAILABLE");
    const message =
      short && !gone
        ? "Some items no longer have enough stock. Update your cart to continue."
        : "Some items in your cart are no longer available. Update your cart to continue.";
    return { kind: "cart-items", message };
  }
  if (error.status === 400 && /cart is empty/i.test(error.message)) {
    return { kind: "cart-empty", message: "Your cart is empty." };
  }
  if (error.status === 400 || error.status === 404) {
    return {
      kind: "address",
      message:
        error.status === 404
          ? "This address is no longer available. Choose or add another address."
          : "We can't deliver to this address right now. Choose or add another address.",
    };
  }
  if (error.status === 422) {
    return { kind: "validation", message: error.errors[0]?.message ?? "Some details are invalid. Please check and try again." };
  }
  if (error.status === 0) {
    return { kind: "server", message: "We couldn't reach ORÈ CARE. Check your connection and try again." };
  }
  return { kind: "server", message: "We couldn't place your order right now. Please try again in a moment." };
}
