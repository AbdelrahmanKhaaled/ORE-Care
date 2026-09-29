import { ApiError } from "@/types/api-error";
import type { AdminUser, LoginResult } from "@/types/auth";

export interface LoginInput {
  email: string;
  password: string;
}

/** Posts to the Next.js login route, which stores the refresh token in an httpOnly cookie. */
export async function loginAdmin(input: LoginInput): Promise<LoginResult> {
  const response = await fetch("/api/auth/login", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !isLoginPayload(body)) {
    throw ApiError.fromBody(response.status, body);
  }
  return body.data;
}

export async function logoutAdmin(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" });
}

function isLoginPayload(value: unknown): value is { success: true; data: { user: AdminUser; accessToken: string } } {
  if (typeof value !== "object" || value === null || !("success" in value) || value.success !== true) return false;
  if (!("data" in value) || typeof value.data !== "object" || value.data === null) return false;
  return "accessToken" in value.data && "user" in value.data;
}
