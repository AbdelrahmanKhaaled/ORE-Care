import { NextResponse } from "next/server";

import { REFRESH_COOKIE } from "@/lib/constants";
import { rejectCrossSiteRequest, rejectNonJsonRequest } from "@/lib/same-origin";
import {
  CUSTOMER_ONLY_MESSAGE,
  backendPost,
  customerFromAccessToken,
  errorResponse,
  isCustomerToken,
  jsonError,
  refreshCookieOptions,
  revokeRefreshToken,
} from "@/lib/server-api";
import type { AuthTokens, CustomerUser } from "@/types/auth";

interface BackendSession {
  user: CustomerUser;
  tokens: AuthTokens;
  isNewUser?: boolean;
}

interface SessionRouteOptions<K extends string> {
  /** Backend endpoint that answers with `{ user, tokens }`. */
  backendPath: string;
  /** Body fields that must be strings; only these are forwarded. */
  fields: readonly K[];
  invalidMessage: string;
  successStatus?: number;
}

/**
 * Same-origin sign-in handler: forwards the listed fields to the backend, refuses staff accounts,
 * keeps the refresh token in an httpOnly cookie and returns only the access token.
 */
export async function handleSessionRoute<K extends string>(
  request: Request,
  { backendPath, fields, invalidMessage, successStatus = 200 }: SessionRouteOptions<K>,
) {
  const rejected = rejectCrossSiteRequest(request) ?? rejectNonJsonRequest(request);
  if (rejected) return rejected;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError("Malformed JSON request body", 400);
  }
  if (typeof body !== "object" || body === null || fields.some((field) => typeof body[field] !== "string")) {
    return jsonError(invalidMessage, 422, "VALIDATION_ERROR");
  }
  const payload = Object.fromEntries(fields.map((field) => [field, body[field]]));

  try {
    const data = await backendPost<BackendSession>(backendPath, payload);

    if (data.user.role !== "CUSTOMER" || !isCustomerToken(data.tokens.accessToken)) {
      await revokeRefreshToken(data.tokens.refreshToken);
      return jsonError(CUSTOMER_ONLY_MESSAGE, 403, "FORBIDDEN");
    }

    const user = customerFromAccessToken(data.tokens.accessToken, data.user);
    const response = NextResponse.json(
      { success: true, data: { user, accessToken: data.tokens.accessToken, isNewUser: data.isNewUser === true } },
      { status: successStatus },
    );
    response.cookies.set(REFRESH_COOKIE, data.tokens.refreshToken, refreshCookieOptions());
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
