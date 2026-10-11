// @vitest-environment node
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";

import config, { assertBuildEnvironment } from "../../next.config";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("next.config production build check", () => {
  it("passes with a valid API URL", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/api/v1");
    expect(config(PHASE_PRODUCTION_BUILD)).toMatchObject({ reactStrictMode: true, poweredByHeader: false });
  });

  it("fails when the API URL is missing", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(
      "Customer build configuration error: NEXT_PUBLIC_API_URL is missing or empty.",
    );
  });

  it("fails when the API URL is empty", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(/NEXT_PUBLIC_API_URL is missing or empty/);
  });

  it("fails when the API URL is not an http(s) URL", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "ftp://api.example.com/api/v1");
    expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(/NEXT_PUBLIC_API_URL must use http:\/\/ or https:\/\//);
    vi.stubEnv("NEXT_PUBLIC_API_URL", "api.example.com");
    expect(() => config(PHASE_PRODUCTION_BUILD)).toThrow(/NEXT_PUBLIC_API_URL must be an absolute/);
  });

  it("does not block the dev server or an already-built production server", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    expect(() => config(PHASE_DEVELOPMENT_SERVER)).not.toThrow();
    expect(() => config(PHASE_PRODUCTION_SERVER)).not.toThrow();
  });

  it("lets `next typegen` generate route types without the variable but still checks `next build`", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    expect(() => assertBuildEnvironment(PHASE_PRODUCTION_BUILD, ["node", "next", "typegen"])).not.toThrow();
    expect(() => assertBuildEnvironment(PHASE_PRODUCTION_BUILD, ["node", "next", "build"])).toThrow(
      /NEXT_PUBLIC_API_URL/,
    );
  });
});

describe("publicEnv", () => {
  it("uses the local API during development and tests when the variable is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    const { publicEnv } = await import("@/lib/env");
    expect(publicEnv.NEXT_PUBLIC_API_URL).toBe("http://localhost:4000/api/v1");
  });

  it("refuses to fall back to localhost in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", undefined);
    await expect(import("@/lib/env")).rejects.toThrow(/NEXT_PUBLIC_API_URL is missing or empty/);
  });

  it("keeps Zod from probing eval, which the Content-Security-Policy blocks", async () => {
    await import("@/lib/env");
    const { z } = await import("zod");
    expect(z.config().jitless).toBe(true);
  });

  it("uses the configured URL without a trailing slash", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/api/v1/");
    const { publicEnv } = await import("@/lib/env");
    expect(publicEnv.NEXT_PUBLIC_API_URL).toBe("https://api.example.com/api/v1");
  });
});
