import type { NextResponse } from "next/server";

import { jsonError } from "@/lib/server-api";

const CROSS_SITE_MESSAGE = "This request was blocked for security reasons.";
const JSON_ONLY_MESSAGE = "Requests must be sent as JSON.";

interface SameOriginOptions {
  /**
   * Browsers omit `Origin` on same-origin GET requests and older Safari also omits
   * `Sec-Fetch-Site`, so a GET with neither header cannot be told apart from a legitimate one.
   */
  allowWithoutHeaders?: boolean;
}

function firstHeaderValue(value: string | null): string | undefined {
  return value?.split(",")[0]?.trim() || undefined;
}

/** The site's own origin as seen by the browser, including behind a reverse proxy. */
function ownOrigins(request: Request): Set<string> {
  const url = new URL(request.url);
  const origins = new Set([url.origin]);
  const host = firstHeaderValue(request.headers.get("x-forwarded-host")) ?? request.headers.get("host");
  if (host) {
    const protocol = firstHeaderValue(request.headers.get("x-forwarded-proto")) ?? url.protocol.slice(0, -1);
    origins.add(`${protocol}://${host}`);
  }
  return origins;
}

export function isSameOriginRequest(request: Request, { allowWithoutHeaders = false }: SameOriginOptions = {}): boolean {
  const origin = request.headers.get("origin");
  if (origin !== null) return ownOrigins(request).has(origin);

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite === "same-origin";

  return allowWithoutHeaders;
}

/** Blocks login/logout/session CSRF: a cross-site request gets a bare 403 before any cookie is read. */
export function rejectCrossSiteRequest(request: Request, options?: SameOriginOptions): NextResponse | null {
  return isSameOriginRequest(request, options) ? null : jsonError(CROSS_SITE_MESSAGE, 403, "CROSS_SITE_REQUEST");
}

/** Forms and `text/plain` can be sent cross-site without a preflight; JSON cannot. */
export function rejectNonJsonRequest(request: Request): NextResponse | null {
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json" ? null : jsonError(JSON_ONLY_MESSAGE, 415, "UNSUPPORTED_MEDIA_TYPE");
}
