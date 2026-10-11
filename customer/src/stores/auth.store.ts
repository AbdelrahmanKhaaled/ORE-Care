import { create } from "zustand";

import type { CustomerUser } from "@/types/auth";

/**
 * - `unknown`: first load, the refresh cookie has not been checked yet.
 * - `authenticated` / `anonymous`: confirmed by `/api/auth/session`.
 * - `unavailable`: a refresh cookie exists but the API could not be reached, so the
 *   session is neither confirmed nor revoked. The cookie is kept and the UI offers a retry.
 */
export type AuthStatus = "unknown" | "authenticated" | "anonymous" | "unavailable";

interface AuthState {
  status: AuthStatus;
  user: CustomerUser | null;
  accessToken: string | null;
  setSession: (user: CustomerUser, accessToken: string) => void;
  updateUser: (patch: Partial<CustomerUser>) => void;
  clearSession: () => void;
  markRestoring: () => void;
  markUnavailable: () => void;
}

/**
 * The access token lives in memory only. The refresh token is an httpOnly cookie set by
 * the Next.js auth routes, so a reload restores the session through `/api/auth/session`
 * instead of reading browser storage.
 */
export const useAuthStore = create<AuthState>((set) => ({
  status: "unknown",
  user: null,
  accessToken: null,
  setSession: (user, accessToken) => set({ status: "authenticated", user, accessToken }),
  updateUser: (patch) => set((state) => (state.user ? { user: { ...state.user, ...patch } } : state)),
  clearSession: () => set({ status: "anonymous", user: null, accessToken: null }),
  markRestoring: () => set({ status: "unknown" }),
  markUnavailable: () => set({ status: "unavailable", accessToken: null }),
}));
