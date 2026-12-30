import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { readRefreshToken } from "@/lib/server-api";
import { endSessionOf } from "@/lib/session-rotation";

export async function POST(request: Request) {
  const refreshToken = await readRefreshToken();
  // The cookie is cleared either way so the browser session ends.
  if (refreshToken) await endSessionOf(refreshToken, request.headers.get("user-agent") ?? "");

  const response = NextResponse.json({ success: true, data: { loggedOut: true } });
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}
