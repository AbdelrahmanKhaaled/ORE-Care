import { describe, expect, it } from "vitest";

import { DEVELOPMENT_API_URL, parseApiUrl } from "@/lib/api-url";

describe("parseApiUrl", () => {
  it.each([
    ["https://api.example.com/api/v1", "https://api.example.com/api/v1"],
    ["http://localhost:4000/api/v1/", "http://localhost:4000/api/v1"],
    ["  https://api.example.com/api/v1  ", "https://api.example.com/api/v1"],
  ])("accepts %j", (raw, expected) => {
    expect(parseApiUrl(raw, { required: true })).toEqual({ ok: true, value: expected });
  });

  it.each([undefined, "", "   "])("fails a required build when the URL is %j", (raw) => {
    const result = parseApiUrl(raw, { required: true });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/^NEXT_PUBLIC_API_URL is missing or empty\./);
  });

  it("falls back to the local API outside production", () => {
    expect(parseApiUrl(undefined, { required: false })).toEqual({ ok: true, value: DEVELOPMENT_API_URL });
    expect(parseApiUrl("", { required: false })).toEqual({ ok: true, value: DEVELOPMENT_API_URL });
  });

  it.each([
    ["api.example.com/api/v1", /absolute http:\/\/ or https:\/\/ URL/],
    ["/api/v1", /absolute http:\/\/ or https:\/\/ URL/],
    ["not a url", /absolute http:\/\/ or https:\/\/ URL/],
    ["ftp://api.example.com/api/v1", /must use http:\/\/ or https:\/\//],
    ["javascript:alert(1)", /must use http:\/\/ or https:\/\//],
    ["https://user:secret@api.example.com/api/v1", /must not contain credentials/],
  ])("rejects %j", (raw, message) => {
    const result = parseApiUrl(raw, { required: true });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(message);
  });

  it("rejects an invalid URL even in development and never echoes the value", () => {
    const result = parseApiUrl("https://user:secret@api.example.com", { required: false });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).not.toContain("secret");
  });
});
