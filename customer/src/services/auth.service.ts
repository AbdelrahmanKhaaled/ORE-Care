import { api, isSessionBody, unwrap } from "@/services/api";
import { ApiError, NETWORK_ERROR_MESSAGE } from "@/types/api-error";
import type { CustomerSession, RequestOtpResult } from "@/types/auth";

export interface StartSignupInput {
  fullName: string;
  phone: string;
  password: string;
}

export interface VerifySignupInput {
  phone: string;
  otpCode: string;
}

export interface LoginInput {
  phone: string;
  password: string;
}

export interface ResetPasswordInput {
  phone: string;
  otpCode: string;
  password: string;
}

/** `POST /auth/register/request-otp`: public, so it goes straight to the API. No account exists yet. */
export async function startSignup(input: StartSignupInput): Promise<RequestOtpResult> {
  const response = await api.post("/auth/register/request-otp", { ...input, acceptTerms: true });
  return unwrap<RequestOtpResult>(response.data);
}

/** `POST /auth/register/resend-otp`: the backend reuses the pending sign-up, so no password is re-sent. */
export async function resendSignupCode(phone: string): Promise<RequestOtpResult> {
  const response = await api.post("/auth/register/resend-otp", { phone });
  return unwrap<RequestOtpResult>(response.data);
}

/** `POST /auth/password/forgot`: answers the same whether or not the number is registered. */
export async function requestPasswordReset(phone: string): Promise<RequestOtpResult> {
  const response = await api.post("/auth/password/forgot", { phone });
  return unwrap<RequestOtpResult>(response.data);
}

/** Posts to a same-origin auth route, which keeps the refresh token in an httpOnly cookie. */
async function postSession(path: string, body: object): Promise<CustomerSession> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(NETWORK_ERROR_MESSAGE, 0, "NETWORK_ERROR");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isSessionBody(payload)) {
    throw ApiError.fromBody(response.status, payload);
  }
  return payload.data;
}

export function verifySignup(input: VerifySignupInput): Promise<CustomerSession> {
  return postSession("/api/auth/verify", input);
}

export function login(input: LoginInput): Promise<CustomerSession> {
  return postSession("/api/auth/login", input);
}

export function resetPassword(input: ResetPasswordInput): Promise<CustomerSession> {
  return postSession("/api/auth/reset-password", input);
}
