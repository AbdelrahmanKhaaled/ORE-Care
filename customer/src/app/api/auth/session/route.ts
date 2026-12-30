import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/same-origin";
import { SessionEndedError, renewSession, sessionEnded } from "@/lib/session-rotation";
import {
  backendGetOptional,
  customerFromAccessToken,
  jsonError,
  readRefreshToken,
  refreshCookieOptions,
  revokeRefreshToken,
} from "@/lib/server-api";
import { ApiError } from "@/types/api-error";
import type { AuthTokens, CustomerUser } from "@/types/auth";

/**
 * Restores the customer session from the httpOnly refresh cookie and rotates it
 * (`POST /auth/refresh`). No cookie is the normal guest state (204), not an error.
 */
export async function GET(request: Request) {
  const rejected = rejectCrossSiteRequest(request, { allowWithoutHeaders: true });
  if (rejected) return rejected;

  const refreshToken = await readRefreshToken();
  if (!refreshToken) {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  const browser = request.headers.get("user-agent") ?? "";
  let tokens: AuthTokens | undefined;
  try {
    tokens = await renewSession(refreshToken, browser);
    const profile = await backendGetOptional<Partial<CustomerUser>>("/users/me", tokens.accessToken);
    const user = customerFromAccessToken(tokens.accessToken, profile);
    if (sessionEnded(refreshToken, browser)) throw new SessionEndedError();
    const response = NextResponse.json(
      { success: true, data: { user, accessToken: tokens.accessToken } },
      { headers: { "Cache-Control": "no-store" } },
    );
    response.cookies.set(REFRESH_COOKIE, tokens.refreshToken, refreshCookieOptions());
    return response;
  } catch (error) {
    if (error instanceof SessionEndedError) {
      const response = jsonError("You are signed out.", 401, "UNAUTHORIZED");
      response.cookies.delete(REFRESH_COOKIE);
      return response;
    }
    // Only a rejected token ends the session; an unreachable API keeps the cookie so a retry can succeed.
    if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
      if (tokens) await revokeRefreshToken(tokens.refreshToken);
      const response = jsonError(error.message, error.status === 403 ? 403 : 401, error.code, error.errors);
      response.cookies.delete(REFRESH_COOKIE);
      return response;
    }

    return jsonError("We couldn't reach ORÈ CARE right now. Please try again in a moment.", 503, "NETWORK_ERROR");
  }
}
