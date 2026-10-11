import { afterEach, describe, expect, it } from "vitest";

import { readNextParam } from "@/features/auth/lib/auth-routes";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("readNextParam", () => {
  it("returns a safe internal destination", () => {
    window.history.replaceState(null, "", "/login?next=%2Forders%2F123%3Ftab%3Dpast");
    expect(readNextParam()).toBe("/orders/123?tab=past");
  });

  it.each([
    "%2F%09%2Fevil.example",
    "%2F%0A%2Fevil.example",
    "%2F%0D%2Fevil.example",
    "%2F%5Cevil.example",
    "%2F%2Fevil.example",
    "https%3A%2F%2Fevil.example",
  ])("drops an unsafe destination (%s)", (next) => {
    window.history.replaceState(null, "", `/signup?next=${next}`);
    expect(readNextParam()).toBeUndefined();
  });
});
