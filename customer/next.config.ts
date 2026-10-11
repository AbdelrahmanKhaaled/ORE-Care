import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

import { parseApiUrl } from "./src/lib/api-url";
import { parseImageOrigins, securityHeaders } from "./src/lib/security-headers";

/** Headers are resolved when Next reads the config, so a production build bakes in its own API origin. */
export function resolveSecurityHeaders(): { key: string; value: string }[] {
  const production = process.env.NODE_ENV === "production";
  const apiUrl = parseApiUrl(process.env.NEXT_PUBLIC_API_URL, { required: false });
  const imageOrigins = parseImageOrigins(process.env.CATALOG_IMAGE_ORIGINS);
  return securityHeaders({
    production,
    apiOrigin: apiUrl.ok ? new URL(apiUrl.value).origin : "'self'",
    extraImageOrigins: imageOrigins.ok ? imageOrigins.value : [],
  });
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: resolveSecurityHeaders() }];
  },
};

function configurationError(message: string): Error {
  const error = new Error(`Customer build configuration error: ${message}`);
  error.stack = error.message;
  return error;
}

/**
 * Next.js loads `.env*` files before this runs, so a production build stops here instead of baking
 * in a bad URL or CSP. `next typegen` loads the config with the same phase but emits no bundle.
 */
export function assertBuildEnvironment(phase: string, argv: readonly string[] = process.argv): void {
  if (phase !== PHASE_PRODUCTION_BUILD || argv.slice(2).includes("typegen")) return;
  const apiUrl = parseApiUrl(process.env.NEXT_PUBLIC_API_URL, { required: true });
  if (!apiUrl.ok) throw configurationError(apiUrl.error);
  const imageOrigins = parseImageOrigins(process.env.CATALOG_IMAGE_ORIGINS);
  if (!imageOrigins.ok) throw configurationError(imageOrigins.error);
}

export default function config(phase: string): NextConfig {
  assertBuildEnvironment(phase);
  return nextConfig;
}
