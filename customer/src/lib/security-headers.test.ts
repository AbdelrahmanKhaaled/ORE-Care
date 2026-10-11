// @vitest-environment node
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";

import config, { resolveSecurityHeaders } from "../../next.config";
import { CATALOG_IMAGE_ORIGINS, HSTS_VALUE, parseImageOrigins } from "./security-headers";

afterEach(() => {
  vi.unstubAllEnvs();
});

function headerMap(): Map<string, string> {
  return new Map(resolveSecurityHeaders().map(({ key, value }) => [key, value]));
}

function cspDirectives(): Map<string, string[]> {
  const csp = headerMap().get("Content-Security-Policy") ?? "";
  return new Map(
    csp.split(";").map((directive) => {
      const [name, ...values] = directive.trim().split(/\s+/);
      return [name, values];
    }),
  );
}

function stubProduction(apiUrl = "https://api.orecare.example/api/v1") {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_API_URL", apiUrl);
}

describe("customer security headers", () => {
  it("applies the headers to every route", async () => {
    stubProduction();
    const routes = await config(PHASE_PRODUCTION_BUILD).headers!();
    expect(routes).toHaveLength(1);
    expect(routes[0].source).toBe("/:path*");
    expect(routes[0].headers.map(({ key }) => key)).toContain("Content-Security-Policy");
  });

  it("sends a locked-down Content-Security-Policy in production", () => {
    stubProduction();
    const csp = cspDirectives();
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
    expect(csp.get("font-src")).toEqual(["'self'"]);
    expect(csp.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp.get("script-src")).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("only allows the browser to connect to itself and the API origin, over HTTP or WebSocket", () => {
    stubProduction("https://api.orecare.example/api/v1/");
    expect(cspDirectives().get("connect-src")).toEqual([
      "'self'",
      "https://api.orecare.example",
      "wss://api.orecare.example",
    ]);
  });

  it("uses the local API origin during development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    expect(cspDirectives().get("connect-src")).toEqual(["'self'", "http://localhost:4000", "ws://localhost:4000"]);
  });

  it("allows self, data:, the API origin (uploaded images) and the catalog image hosts, without wildcards", () => {
    stubProduction();
    const imgSrc = cspDirectives().get("img-src");
    expect(imgSrc).toEqual(["'self'", "data:", "https://api.orecare.example", ...CATALOG_IMAGE_ORIGINS]);
    expect(imgSrc).toContain("https://images.unsplash.com");
    expect(headerMap().get("Content-Security-Policy")).not.toMatch(/\*|https:(?!\/\/)/);
  });

  it("adds configured extra catalog image origins", () => {
    stubProduction();
    vi.stubEnv("CATALOG_IMAGE_ORIGINS", "https://cdn.orecare.example, https://images.unsplash.com");
    expect(cspDirectives().get("img-src")).toEqual([
      "'self'",
      "data:",
      "https://api.orecare.example",
      "https://images.unsplash.com",
      "https://cdn.orecare.example",
    ]);
  });

  it("never allows unsafe-eval in production, only for the React dev runtime", () => {
    stubProduction();
    expect(headerMap().get("Content-Security-Policy")).not.toContain("unsafe-eval");
    vi.stubEnv("NODE_ENV", "development");
    expect(cspDirectives().get("script-src")).toContain("'unsafe-eval'");
  });

  it("sends HSTS only in production", () => {
    stubProduction();
    expect(headerMap().get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
    expect(HSTS_VALUE).toBe("max-age=31536000; includeSubDomains");

    vi.stubEnv("NODE_ENV", "development");
    expect(headerMap().has("Strict-Transport-Security")).toBe(false);
    vi.stubEnv("NODE_ENV", "test");
    expect(headerMap().has("Strict-Transport-Security")).toBe(false);
  });

  it("keeps the existing security headers", () => {
    for (const env of ["production", "development"]) {
      vi.stubEnv("NODE_ENV", env);
      const headers = headerMap();
      expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(headers.get("X-Frame-Options")).toBe("DENY");
      expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
      expect(headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
    }
  });
});

describe("CATALOG_IMAGE_ORIGINS", () => {
  it("accepts an empty value and bare https origins", () => {
    expect(parseImageOrigins(undefined)).toEqual({ ok: true, value: [] });
    expect(parseImageOrigins(" https://cdn.example.com/ ,https://img.example.com")).toEqual({
      ok: true,
      value: ["https://cdn.example.com", "https://img.example.com"],
    });
  });

  it.each(["http://cdn.example.com", "https://*.example.com", "https://cdn.example.com/images", "cdn.example.com", "*"])(
    "rejects %s",
    (entry) => {
      expect(parseImageOrigins(entry).ok).toBe(false);
    },
  );

  it("fails the production build when it is invalid", () => {
    stubProduction();
    vi.stubEnv("CATALOG_IMAGE_ORIGINS", "https://*.example.com");
    expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(/Customer build configuration error: CATALOG_IMAGE_ORIGINS/);
  });
});
