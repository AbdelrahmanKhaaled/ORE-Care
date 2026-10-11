import { describe, expect, it } from "vitest";

import { loginPathFor, safeNextPath } from "@/lib/safe-redirect";

describe("safeNextPath", () => {
  it("keeps same-origin paths", () => {
    expect(safeNextPath("/account")).toBe("/account");
    expect(safeNextPath("/account?tab=orders")).toBe("/account?tab=orders");
  });

  it.each([
    ["/", "/"],
    ["/cart", "/cart"],
    ["/checkout", "/checkout"],
    ["/orders/123", "/orders/123"],
    ["/orders?tab=past#latest", "/orders?tab=past#latest"],
    ["/search?q=100%25", "/search?q=100%25"],
    ["/account?next=%2Fcart", "/account?next=%2Fcart"],
  ])("keeps internal path %s", (value, expected) => {
    expect(safeNextPath(value)).toBe(expected);
  });

  it.each([
    "https://evil.example",
    "http://evil.example/account",
    "javascript:alert(1)",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/account\\..\\\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    "\t//evil.example",
    "/\u0000/evil.example",
    "/%09/evil.example",
    "/%0a/evil.example",
    "/%0D/evil.example",
    "/%5Cevil.example",
    "/%2F/evil.example",
    "/%252F/evil.example",
    "/%2509/evil.example",
    "account",
    "",
  ])("rejects unsafe value %j", (value) => {
    expect(safeNextPath(value)).toBe("/account");
  });

  it("checks guest-only pages after path normalisation", () => {
    expect(safeNextPath("/account/../login")).toBe("/account");
  });

  it("never sends a signed-in customer back to a sign-in page", () => {
    expect(safeNextPath("/login")).toBe("/account");
    expect(safeNextPath("/verify?next=/account")).toBe("/account");
    expect(safeNextPath(null, "/")).toBe("/");
  });
});

describe("loginPathFor", () => {
  it("encodes the destination", () => {
    expect(loginPathFor("/account", "?tab=orders")).toBe("/login?next=%2Faccount%3Ftab%3Dorders");
    expect(loginPathFor("/")).toBe("/login");
  });
});
