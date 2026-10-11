import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { REFRESH_COOKIE, REFRESH_MAX_AGE_SECONDS } from "@/lib/constants";
import { publicEnv } from "@/lib/env";
import { ApiError } from "@/types/api-error";
import type { CustomerUser } from "@/types/auth";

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

export const CUSTOMER_ONLY_MESSAGE =
  "This account can't sign in to the ORÈ CARE store. Staff accounts use the admin dashboard.";

const UNREACHABLE_MESSAGE = "We couldn't reach ORÈ CARE right now. Please try again in a moment.";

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

async function backendRequest<TData>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  { body, accessToken }: { body?: unknown; accessToken?: string } = {},
): Promise<TData> {
  const response = await fetch(`${publicEnv.NEXT_PUBLIC_API_URL}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...(accessToken && { Authorization: `Bearer ${accessToken}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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

export function backendPost<TData>(path: string, body: unknown): Promise<TData> {
  return backendRequest<TData>("POST", path, { body });
}

export function backendPatch<TData>(path: string, body: unknown, accessToken: string): Promise<TData> {
  return backendRequest<TData>("PATCH", path, { body, accessToken });
}

/** Best-effort authenticated GET; returns `undefined` on any failure. */
export async function backendGetOptional<TData>(path: string, accessToken: string): Promise<TData | undefined> {
  try {
    return await backendRequest<TData>("GET", path, { accessToken });
  } catch {
    return undefined;
  }
}

/** Revokes a refresh token that must not become a browser session. Failures are ignored. */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
  try {
    await backendPost<unknown>("/auth/logout", { refreshToken });
  } catch {
    // The token is never handed to the browser, so an unrevoked token simply expires.
  }
}

export function isCustomerToken(accessToken: string): boolean {
  return decodeJwt(accessToken).role === "CUSTOMER";
}

/** The JWT carries identity and role but not the display name, so the profile fills the rest. */
export function customerFromAccessToken(accessToken: string, profile?: Partial<CustomerUser>): CustomerUser {
  const claims = decodeJwt(accessToken);
  if (!claims.userId || claims.role !== "CUSTOMER") {
    throw new ApiError(CUSTOMER_ONLY_MESSAGE, 403, "FORBIDDEN");
  }

  return {
    id: claims.userId,
    fullName: profile?.fullName ?? "",
    email: profile?.email ?? claims.email ?? null,
    phoneE164: profile?.phoneE164 ?? claims.phoneE164 ?? "",
    role: "CUSTOMER",
    status: profile?.status ?? "ACTIVE",
    avatarUrl: profile?.avatarUrl ?? null,
  };
}

export function jsonError(message: string, status: number, code = "REQUEST_FAILED", errors: unknown[] = []) {
  return NextResponse.json({ success: false, message, code, errors }, { status });
}

/** Maps a thrown backend failure onto the same envelope; an unreachable API becomes 502. */
export function errorResponse(error: unknown) {
  if (error instanceof ApiError && error.status > 0) {
    return jsonError(error.message, error.status, error.code, error.errors);
  }
  return jsonError(UNREACHABLE_MESSAGE, 502, "NETWORK_ERROR");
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
