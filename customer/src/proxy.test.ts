// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { REFRESH_COOKIE } from "@/lib/constants";
import { config, proxy } from "@/proxy";

function request(path: string, withSession = false) {
  const req = new NextRequest(new URL(path, "http://localhost:3001"));
  if (withSession) req.cookies.set(REFRESH_COOKIE, "refresh-token");
  return req;
}

function location(response: Response) {
  const value = response.headers.get("location");
  return value ? new URL(value).pathname + new URL(value).search : null;
}

describe("proxy route gate", () => {
  it("sends guests from protected pages to sign-in with the destination", () => {
    const response = proxy(request("/account?tab=orders"));
    expect(response.status).toBe(307);
    expect(location(response)).toBe("/login?next=%2Faccount%3Ftab%3Dorders");
  });

  it("lets a customer with a session cookie open protected pages", () => {
    const response = proxy(request("/account", true));
    expect(location(response)).toBeNull();
    expect(location(proxy(request("/cart", true)))).toBeNull();
  });

  it("protects the cart", () => {
    expect(location(proxy(request("/cart")))).toBe("/login?next=%2Fcart");
  });

  it("sends signed-in customers away from guest-only pages", () => {
    expect(location(proxy(request("/login", true)))).toBe("/account");
    expect(location(proxy(request("/signup", true)))).toBe("/account");
    expect(location(proxy(request("/verify?next=%2Faccount%3Ftab%3D1", true)))).toBe("/account?tab=1");
    expect(location(proxy(request("/forgot-password", true)))).toBe("/account");
    expect(location(proxy(request("/reset-password", true)))).toBe("/account");
  });

  it("ignores an off-site next parameter", () => {
    expect(location(proxy(request("/login?next=https://evil.example", true)))).toBe("/account");
  });

  it.each([
    "/login?next=%2F%09%2Fevil.example",
    "/login?next=%2F%0A%2Fevil.example",
    "/signup?next=%2F%0D%2Fevil.example",
    "/verify?next=%2F%5Cevil.example",
    "/login?next=%2F%2Fevil.example",
    "/login?next=%2F%252F%2Fevil.example",
  ])("keeps the redirect on-site for %s", (path) => {
    const value = proxy(request(path, true)).headers.get("location");
    expect(value && new URL(value).origin).toBe("http://localhost:3001");
    expect(location(proxy(request(path, true)))).toBe("/account");
  });

  it("lets guests open the sign-in pages", () => {
    expect(location(proxy(request("/login")))).toBeNull();
    expect(location(proxy(request("/verify")))).toBeNull();
  });

  it("protects checkout and the order confirmation", () => {
    expect(location(proxy(request("/checkout")))).toBe("/login?next=%2Fcheckout");
    expect(location(proxy(request("/checkout/success/abc")))).toBe("/login?next=%2Fcheckout%2Fsuccess%2Fabc");
    expect(location(proxy(request("/checkout", true)))).toBeNull();
  });

  it("protects the order list and order details", () => {
    expect(location(proxy(request("/orders")))).toBe("/login?next=%2Forders");
    expect(location(proxy(request("/orders/abc")))).toBe("/login?next=%2Forders%2Fabc");
    expect(location(proxy(request("/orders?tab=past", true)))).toBeNull();
  });

  it("protects the wishlist and saved addresses", () => {
    expect(location(proxy(request("/wishlist")))).toBe("/login?next=%2Fwishlist");
    expect(location(proxy(request("/account/addresses")))).toBe("/login?next=%2Faccount%2Faddresses");
    expect(location(proxy(request("/account/skin-profile")))).toBe("/login?next=%2Faccount%2Fskin-profile");
    expect(location(proxy(request("/account/skin-analysis")))).toBe("/login?next=%2Faccount%2Fskin-analysis");
    expect(location(proxy(request("/account/notifications")))).toBe("/login?next=%2Faccount%2Fnotifications");
    expect(location(proxy(request("/wishlist", true)))).toBeNull();
  });

  it("only runs on account, cart, checkout, orders, wishlist and sign-in routes", () => {
    expect(config.matcher).toEqual([
      "/account/:path*",
      "/cart",
      "/checkout/:path*",
      "/orders/:path*",
      "/wishlist",
      "/login",
      "/signup",
      "/verify",
      "/forgot-password",
      "/reset-password",
    ]);
  });
});
