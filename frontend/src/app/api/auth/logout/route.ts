import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { backendPost, readRefreshToken } from "@/lib/server-api";

export async function POST() {
  const refreshToken = await readRefreshToken();
  if (refreshToken) {
    try {
      await backendPost<unknown>("/auth/logout", { refreshToken });
    } catch {
      // The cookie is cleared either way so the browser session ends.
    }
  }

  const response = NextResponse.json({ success: true, data: { loggedOut: true } });
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}
