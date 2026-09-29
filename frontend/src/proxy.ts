import { NextResponse, type NextRequest } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";

/**
 * Next.js 16 route gate (the replacement for `middleware.ts`).
 * A session exists only when the httpOnly refresh cookie is present.
 * Role checks still happen against the API after the access token is restored.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = Boolean(request.cookies.get(REFRESH_COOKIE)?.value);
  const isLogin = pathname === "/login";

  if (isLogin && hasSession) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (!isLogin && !hasSession) {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/") loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
