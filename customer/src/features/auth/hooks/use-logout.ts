"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { notifySuccess } from "@/lib/notify";
import { endSession } from "@/services/api";

/** Shared by every sign-out entry point so they all revoke the session the same way. */
export function useLogout() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const logout = useCallback(async () => {
    setPending(true);
    try {
      await endSession();
      notifySuccess("You're signed out", "See you soon.");
      router.replace("/");
      router.refresh();
    } finally {
      setPending(false);
    }
  }, [router]);

  return { logout, pending };
}
