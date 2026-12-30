import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/same-origin";
import { readRefreshToken } from "@/lib/server-api";
import { endSessionOf } from "@/lib/session-rotation";

/** Revokes the refresh token (`POST /auth/logout`) and always clears the cookie. */
export async function POST(request: Request) {
  const rejected = rejectCrossSiteRequest(request);
  if (rejected) return rejected;

  const refreshToken = await readRefreshToken();
  if (refreshToken) await endSessionOf(refreshToken, request.headers.get("user-agent") ?? "");

  const response = NextResponse.json({ success: true, data: { loggedOut: true } });
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}
