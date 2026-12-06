import { describe, expect, it } from "vitest";

import {
  addressLine,
  addressRegion,
  addressSchema,
  cartSignature,
  checkoutProblem,
  initialAddressId,
  successPath,
  toAddressInput,
} from "@/features/checkout/lib/checkout";
import { cartItem, cartOf, serum } from "@/test/cart-fixtures";
import { address, workAddress } from "@/test/checkout-fixtures";
import { ApiError } from "@/types/api-error";

const valid = {
  label: "Home",
  recipientName: "Nour Hassan",
  recipientPhone: "010 0000 0011",
  cityName: " Riyadh ",
  areaName: "Al   Olaya",
  street: "Abbas El Akkad",
  building: "15",
  floor: "",
  apartment: " 7 ",
  landmark: "",
  shortAddress: "abcd1234",
  isDefault: false,
};

describe("addressSchema", () => {
  it("normalizes the phone, trims text and turns empty optionals into null", () => {
    const parsed = addressSchema.parse(valid);
    expect(parsed.recipientPhone).toBe("+201000000011");
    expect(parsed.floor).toBeNull();
    expect(parsed.apartment).toBe("7");
    expect(parsed.shortAddress).toBe("ABCD1234");
    expect(toAddressInput(parsed).shortAddress).toBe("ABCD1234");
    expect(toAddressInput(parsed)).not.toHaveProperty("areaId");
    expect(toAddressInput(parsed)).toMatchObject({ cityName: "Riyadh", areaName: "Al Olaya" });
  });

  it("reports every missing required field", () => {
    const result = addressSchema.safeParse({ ...valid, recipientName: "", recipientPhone: "123", cityName: " ", areaName: "", street: "", building: "" });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((issue) => issue.path[0]);
    expect(fields).toEqual(expect.arrayContaining(["recipientName", "recipientPhone", "cityName", "areaName", "street", "building"]));
  });
});

describe("short address (SPL)", () => {
  const check = (shortAddress: string) => addressSchema.safeParse({ ...valid, shortAddress }).success;

  it("is required and must be exactly 4 letters followed by 4 digits", () => {
    expect(check("")).toBe(false);
    expect(check("ABC1234")).toBe(false);
    expect(check("ABCDE1234")).toBe(false);
    expect(check("1234ABCD")).toBe(false);
    expect(check("ABCD123")).toBe(false);
    expect(check("AB-D1234")).toBe(false);
    expect(check("ABCD1234")).toBe(true);
    expect(check(" abcd1234 ")).toBe(true);
  });
});

describe("address helpers", () => {
  it("formats the line and region", () => {
    expect(addressLine(address())).toBe("Abbas El Akkad, Building 15, Floor 3, Apt 7");
    expect(addressLine(workAddress())).toBe("Road 9, Building 4");
    expect(addressRegion(address())).toBe("Nasr City, Cairo");
  });

  it("prefers the default deliverable address, else the first deliverable one", () => {
    expect(initialAddressId([workAddress(), address()])).toBe("addr-1");
    const closed = address({ area: { id: "a", name: "X", cityId: "c", isDeliverable: false } });
    expect(initialAddressId([closed, workAddress()])).toBe("addr-2");
    expect(initialAddressId([closed])).toBeNull();
    expect(initialAddressId([])).toBeNull();
  });

  it("builds an encoded success path", () => {
    expect(successPath("order 1")).toBe("/checkout/success/order%201");
  });
});

describe("cartSignature", () => {
  it("changes when a line or quantity changes", () => {
    const base = cartSignature(cartOf([cartItem(), serum()]));
    expect(base).toBe("item-1:2|item-2:1");
    expect(cartSignature(cartOf([cartItem({ quantity: 3 }), serum()]))).not.toBe(base);
    expect(cartSignature(undefined)).toBe("");
  });
});

describe("checkoutProblem", () => {
  it("maps stock, cart, address, validation and server failures", () => {
    expect(
      checkoutProblem(new ApiError("x", 409, "CONFLICT", [], { items: [{ reason: "INSUFFICIENT_STOCK" }] })).message,
    ).toMatch(/enough stock/);
    expect(checkoutProblem(new ApiError("x", 409, "CONFLICT", [], { items: [{ reason: "UNAVAILABLE" }] })).message).toMatch(
      /no longer available/,
    );
    expect(checkoutProblem(new ApiError("x", 409, "CONFLICT", [], { reason: "CART_CHANGED" })).kind).toBe("cart-changed");
    expect(checkoutProblem(new ApiError("Cart is empty", 400)).kind).toBe("cart-empty");
    expect(checkoutProblem(new ApiError("Address not found", 404)).kind).toBe("address");
    expect(checkoutProblem(new ApiError("Selected address is not available for delivery", 400)).kind).toBe("address");
    expect(checkoutProblem(new ApiError("Invalid", 422, "VALIDATION", [{ path: "notes", message: "Too long" }])).message).toBe(
      "Too long",
    );
    expect(checkoutProblem(new ApiError("down", 500)).kind).toBe("server");
    expect(checkoutProblem(new ApiError("offline", 0)).message).toMatch(/connection/);
    expect(checkoutProblem(new Error("boom")).kind).toBe("server");
  });
});
