import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import {
  backendGetOptional,
  readRefreshToken,
  refreshCookieOptions,
  userFromAccessToken,
} from "@/lib/server-api";
import { SessionEndedError, renewSession, sessionEnded } from "@/lib/session-rotation";
import type { AdminUser } from "@/types/auth";
import { ApiError } from "@/types/api-error";

/**
 * Restores an admin session from the httpOnly refresh cookie and rotates it.
 * No cookie is a normal guest state (204), not an error, so the sign-in page
 * stays free of failed requests; a rejected token is still 401/403.
 */
export async function GET(request: Request) {
  const refreshToken = await readRefreshToken();
  if (!refreshToken) {
    return new NextResponse(null, { status: 204 });
  }

  const browser = request.headers.get("user-agent") ?? "";
  try {
    const tokens = await renewSession(refreshToken, browser);
    // The JWT has no display name, so the header would show the email after a reload without this lookup.
    const profile = await backendGetOptional<Partial<AdminUser>>("/users/me", tokens.accessToken);
    const user = userFromAccessToken(tokens.accessToken, profile);
    if (sessionEnded(refreshToken, browser)) throw new SessionEndedError();
    const response = NextResponse.json({
      success: true,
      data: { user, accessToken: tokens.accessToken },
    });
    response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions());
    return response;
  } catch (error) {
    if (error instanceof SessionEndedError) {
      const response = NextResponse.json({ success: false, message: "You are signed out", code: "UNAUTHORIZED", errors: [] }, { status: 401 });
      response.cookies.delete(REFRESH_COOKIE);
      return response;
    }
    // Only a rejected token ends the session; an unreachable API keeps the cookie so a retry can succeed.
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      const response = NextResponse.json(
        { success: false, message: error.message, code: error.code, errors: error.errors },
        { status: error.status === 403 ? 403 : 401 },
      );
      response.cookies.delete(REFRESH_COOKIE);
      return response;
    }

    return NextResponse.json(
      { success: false, message: "Unable to reach the ORÈ CARE API", code: "NETWORK_ERROR", errors: [] },
      { status: 503 },
    );
  }
}
