import { create } from "zustand";

import type { AdminUser } from "@/types/auth";

/**
 * - `unknown`: session restore has not finished yet.
 * - `unavailable`: a refresh cookie exists but the API could not be reached, so the
 *   session is neither confirmed nor revoked. The cookie is kept and the shell offers a retry.
 */
export type AuthStatus = "unknown" | "authenticated" | "anonymous" | "unavailable";

interface AuthState {
  status: AuthStatus;
  user: AdminUser | null;
  accessToken: string | null;
  setSession: (user: AdminUser, accessToken: string) => void;
  clearSession: () => void;
  markRestoring: () => void;
  markUnavailable: () => void;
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
  markRestoring: () => set({ status: "unknown" }),
  markUnavailable: () => set({ status: "unavailable", accessToken: null }),
}));
