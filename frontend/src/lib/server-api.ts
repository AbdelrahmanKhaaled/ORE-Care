import { cookies } from "next/headers";

import { REFRESH_COOKIE, REFRESH_MAX_AGE_SECONDS } from "@/lib/constants";
import { publicEnv } from "@/lib/env";
import { isAdminRole } from "@/lib/permissions";
import type { AdminUser, AuthTokens } from "@/types/auth";
import { ApiError } from "@/types/api-error";

interface SuccessEnvelope<TData> {
  success: true;
  data: TData;
}

interface JwtClaims {
  userId?: string;
  email?: string | null;
  phoneE164?: string;
  role?: string;
}

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: REFRESH_MAX_AGE_SECONDS,
  };
}

export async function readRefreshToken(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(REFRESH_COOKIE)?.value;
}

export async function backendPost<TData>(path: string, body: unknown): Promise<TData> {
  const response = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError("The API returned a non-JSON response", response.status, "INVALID_RESPONSE");
  }

  if (!isSuccess<TData>(payload)) {
    throw ApiError.fromBody(response.status, payload);
  }

  return payload.data;
}

/** Authenticated GET used for best-effort profile lookups; returns `undefined` on any failure. */
export async function backendGetOptional<TData>(path: string, accessToken: string): Promise<TData | undefined> {
  try {
    const response = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const payload: unknown = await response.json();
    return response.ok && isSuccess<TData>(payload) ? payload.data : undefined;
  } catch {
    return undefined;
  }
}

export function userFromAccessToken(accessToken: string, profile?: Partial<AdminUser>): AdminUser {
  const claims = decodeJwt(accessToken);
  if (!claims.userId || !isAdminRole(claims.role)) {
    throw new ApiError("This account cannot open the admin dashboard", 403, "FORBIDDEN");
  }

  return {
    id: claims.userId,
    fullName: profile?.fullName ?? claims.email ?? "Administrator",
    email: profile?.email ?? claims.email ?? null,
    phoneE164: profile?.phoneE164 ?? claims.phoneE164 ?? "",
    role: claims.role,
    status: profile?.status ?? "ACTIVE",
    avatarUrl: profile?.avatarUrl ?? null,
  };
}

export function isAuthTokens(value: unknown): value is AuthTokens {
  return (
    typeof value === "object" &&
    value !== null &&
    "accessToken" in value &&
    typeof value.accessToken === "string" &&
    "refreshToken" in value &&
    typeof value.refreshToken === "string"
  );
}

function isSuccess<TData>(value: unknown): value is SuccessEnvelope<TData> {
  return typeof value === "object" && value !== null && "success" in value && value.success === true && "data" in value;
}

function decodeJwt(token: string): JwtClaims {
  const segment = token.split(".")[1];
  if (!segment) {
    throw new ApiError("Invalid access token", 401, "UNAUTHORIZED");
  }
  try {
    return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as JwtClaims;
  } catch {
    throw new ApiError("Invalid access token", 401, "UNAUTHORIZED");
  }
}
