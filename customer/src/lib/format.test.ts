import { describe, expect, it } from "vitest";

import { discountPercent, formatCount, formatPrice } from "@/lib/format";

describe("formatPrice", () => {
  it("formats Saudi riyals like the admin dashboard", () => {
    expect(formatPrice(1250)).toBe("1,250 SAR");
    expect(formatPrice(34.5)).toBe("34.5 SAR");
  });
});

describe("discountPercent", () => {
  it("returns the rounded saving", () => {
    expect(discountPercent(430, 480)).toBe(10);
    expect(discountPercent(30, 48)).toBe(38);
  });

  it("ignores missing, equal or lower compare-at prices", () => {
    expect(discountPercent(430, null)).toBeNull();
    expect(discountPercent(430, 430)).toBeNull();
    expect(discountPercent(430, 400)).toBeNull();
  });
});

describe("formatCount", () => {
  it("pluralises", () => {
    expect(formatCount(1, "product")).toBe("1 product");
    expect(formatCount(1200, "product")).toBe("1,200 products");
  });
});
