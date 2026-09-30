"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { endSession } from "@/services/api";

/** Shared by the sidebar and header so both sign-out entry points behave identically. */
export function useLogout() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const logout = useCallback(async () => {
    setPending(true);
    try {
      await endSession();
      router.replace("/login");
    } finally {
      setPending(false);
    }
  }, [router]);

  return { logout, pending };
}
