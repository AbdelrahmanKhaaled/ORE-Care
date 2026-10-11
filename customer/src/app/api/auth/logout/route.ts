import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/same-origin";
import { readRefreshToken, revokeRefreshToken } from "@/lib/server-api";

/** Revokes the refresh token (`POST /auth/logout`) and always clears the cookie. */
export async function POST(request: Request) {
  const rejected = rejectCrossSiteRequest(request);
  if (rejected) return rejected;

  const refreshToken = await readRefreshToken();
  if (refreshToken) await revokeRefreshToken(refreshToken);

  const response = NextResponse.json({ success: true, data: { loggedOut: true } });
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}
