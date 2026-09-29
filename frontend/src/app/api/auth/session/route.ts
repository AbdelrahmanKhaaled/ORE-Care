import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { backendPost, readRefreshToken, refreshCookieOptions, userFromAccessToken } from "@/lib/server-api";
import type { AuthTokens } from "@/types/auth";
import { ApiError } from "@/types/api-error";

/** Restores an admin session from the httpOnly refresh cookie and rotates it. */
export async function GET() {
  const refreshToken = await readRefreshToken();
  if (!refreshToken) {
    return NextResponse.json({ success: false, message: "Authentication required", errors: [] }, { status: 401 });
  }

  try {
    const tokens = await backendPost<AuthTokens>("/auth/refresh", { refreshToken });
    const user = userFromAccessToken(tokens.accessToken);
    const response = NextResponse.json({
      success: true,
      data: { user, accessToken: tokens.accessToken },
    });
    response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions());
    return response;
  } catch (error) {
    const response =
      error instanceof ApiError
        ? NextResponse.json(
            { success: false, message: error.message, code: error.code, errors: error.errors },
            { status: error.status || 401 },
          )
        : NextResponse.json(
            { success: false, message: "Unable to reach the ORÈ CARE API", code: "NETWORK_ERROR", errors: [] },
            { status: 502 },
          );
    response.cookies.delete(REFRESH_COOKIE);
    return response;
  }
}
