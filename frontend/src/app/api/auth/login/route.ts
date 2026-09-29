import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { isAdminRole } from "@/lib/permissions";
import { backendPost, refreshCookieOptions, userFromAccessToken } from "@/lib/server-api";
import type { AdminUser, AuthTokens } from "@/types/auth";
import { ApiError } from "@/types/api-error";

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

interface LoginData {
  user: AdminUser;
  tokens: AuthTokens;
}

export async function POST(request: Request) {
  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return NextResponse.json({ success: false, message: "Malformed JSON request body", errors: [] }, { status: 400 });
  }

  if (typeof body.email !== "string" || typeof body.password !== "string") {
    return NextResponse.json({ success: false, message: "Email and password are required", errors: [] }, { status: 422 });
  }

  try {
    const data = await backendPost<LoginData>("/auth/admin/login", {
      email: body.email,
      password: body.password,
    });

    if (!isAdminRole(data.user.role)) {
      return NextResponse.json(
        { success: false, message: "This account cannot open the admin dashboard", code: "FORBIDDEN", errors: [] },
        { status: 403 },
      );
    }

    const user = userFromAccessToken(data.tokens.accessToken, data.user);
    const response = NextResponse.json({
      success: true,
      data: { user, accessToken: data.tokens.accessToken },
    });
    response.cookies.set(REFRESH_COOKIE, data.tokens.refreshToken, refreshCookieOptions());
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { success: false, message: error.message, code: error.code, errors: error.errors },
      { status: error.status || 500 },
    );
  }
  return NextResponse.json(
    { success: false, message: "Unable to reach the ORÈ CARE API", code: "NETWORK_ERROR", errors: [] },
    { status: 502 },
  );
}
