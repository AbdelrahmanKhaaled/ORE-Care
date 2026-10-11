import { NextResponse, type NextRequest } from "next/server";

import {
  DEFAULT_AUTHENTICATED_PATH,
  GUEST_ONLY_PATHS,
  PROTECTED_PATHS,
  REFRESH_COOKIE,
  matchesPath,
} from "@/lib/constants";
import { loginPathFor, safeNextPath } from "@/lib/safe-redirect";

/**
 * Next.js 16 route gate. A session exists only when the httpOnly refresh cookie is present;
 * the role and token validity are confirmed by `/api/auth/session` once the page loads.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(REFRESH_COOKIE)?.value);

  if (matchesPath(pathname, PROTECTED_PATHS) && !hasSession) {
    return NextResponse.redirect(new URL(loginPathFor(pathname, search), request.url));
  }

  if (matchesPath(pathname, GUEST_ONLY_PATHS) && hasSession) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"), DEFAULT_AUTHENTICATED_PATH);
    return NextResponse.redirect(new URL(next, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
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
  ],
};
