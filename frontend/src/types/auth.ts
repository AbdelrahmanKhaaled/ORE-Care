import type { AdminRole } from "@/lib/constants";

export interface AdminUser {
  id: string;
  fullName: string;
  email: string | null;
  phoneE164: string;
  role: AdminRole;
  status: "ACTIVE" | "SUSPENDED";
  avatarUrl: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginResult {
  user: AdminUser;
  accessToken: string;
}
