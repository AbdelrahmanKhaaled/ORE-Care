"use client";

import { useEffect, type ReactNode } from "react";

import { restoreSession } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";

export function AuthProvider({ children }: { children: ReactNode }) {
  const setSession = useAuthStore((state) => state.setSession);
  const clearSession = useAuthStore((state) => state.clearSession);

  useEffect(() => {
    let active = true;

    restoreSession()
      .then((session) => {
        if (!active) return;
        if (session) setSession(session.user, session.accessToken);
        else clearSession();
      })
      .catch(() => {
        if (active) clearSession();
      });

    return () => {
      active = false;
    };
  }, [clearSession, setSession]);

  return children;
}
