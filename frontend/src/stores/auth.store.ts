import { create } from "zustand";

import type { AdminUser } from "@/types/auth";

export type AuthStatus = "unknown" | "authenticated" | "anonymous";

interface AuthState {
  status: AuthStatus;
  user: AdminUser | null;
  accessToken: string | null;
  setSession: (user: AdminUser, accessToken: string) => void;
  clearSession: () => void;
}

/**
 * Access token lives in memory only. The refresh token is an httpOnly cookie
 * set by the Next.js auth routes, so page reloads restore the session through
 * `/api/auth/session` instead of reading browser storage.
 */
export const useAuthStore = create<AuthState>((set) => ({
  status: "unknown",
  user: null,
  accessToken: null,
  setSession: (user, accessToken) => set({ status: "authenticated", user, accessToken }),
  clearSession: () => set({ status: "anonymous", user: null, accessToken: null }),
}));
