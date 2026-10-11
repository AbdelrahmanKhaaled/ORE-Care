import { describe, expect, it } from "vitest";

import { formatPhoneForDisplay, maskPhone, normalizeEgyptianPhone, normalizeMobilePhone } from "@/lib/phone";

describe("normalizeEgyptianPhone", () => {
  it.each([
    ["01012345678", "+201012345678"],
    ["010 1234 5678", "+201012345678"],
    ["1112345678", "+201112345678"],
    ["201212345678", "+201212345678"],
    ["+201512345678", "+201512345678"],
    ["(015)-1234-5678", "+201512345678"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeEgyptianPhone(input)).toBe(expected);
  });

  it.each(["", "0101234567", "01312345678", "+966501234567", "abc"])("rejects %s", (input) => {
    expect(normalizeEgyptianPhone(input)).toBeNull();
  });
});

describe("normalizeMobilePhone (Egypt + GCC)", () => {
  it.each([
    ["EG", "010 1234 5678", "+201012345678"],
    ["EG", "1012345678", "+201012345678"],
    ["EG", "201012345678", "+201012345678"],
    ["SA", "050 123 4567", "+966501234567"],
    ["SA", "501234567", "+966501234567"],
    ["SA", "966501234567", "+966501234567"],
    ["AE", "050-123-4567", "+971501234567"],
    ["KW", "5001 2345", "+96550012345"],
    ["QA", "3312 3456", "+97433123456"],
    ["BH", "3612 3456", "+97336123456"],
    ["OM", "9123 4567", "+96891234567"],
    ["EG", "+966 50 123 4567", "+966501234567"],
    ["SA", "0020 101 234 5678", "+201012345678"],
  ] as const)("%s: normalizes %s", (country, input, expected) => {
    expect(normalizeMobilePhone(input, country)).toBe(expected);
  });

  it.each([
    ["EG", "501234567"],
    ["SA", "01012345678"],
    ["KW", "4001 2345"],
    ["EG", "+14155552671"],
    ["EG", ""],
    ["EG", "phone"],
  ] as const)("%s: rejects %s", (country, input) => {
    expect(normalizeMobilePhone(input, country)).toBeNull();
  });
});

describe("phone display", () => {
  it("formats and masks E.164 numbers", () => {
    expect(formatPhoneForDisplay("+201012345678")).toBe("+20 101 234 5678");
    expect(maskPhone("+201012345678")).toBe("+20 10• ••• 5678");
  });

  it("formats and masks Gulf numbers", () => {
    expect(formatPhoneForDisplay("+966501234567")).toBe("+966 50 123 4567");
    expect(formatPhoneForDisplay("+96550012345")).toBe("+965 5001 2345");
    expect(maskPhone("+966501234567")).toBe("+966 50• ••• 567");
    expect(maskPhone("+96550012345")).toBe("+965 50• ••• 345");
  });
});
