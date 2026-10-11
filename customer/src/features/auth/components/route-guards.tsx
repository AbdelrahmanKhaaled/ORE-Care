"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { ErrorState } from "@/components/ui/error-state";
import { readNextParam } from "@/features/auth/lib/auth-routes";
import { loginPathFor, safeNextPath } from "@/lib/safe-redirect";
import { bootstrapSession } from "@/services/api";
import { useAuthStore } from "@/stores/auth.store";

interface RequireAuthProps {
  children: ReactNode;
  fallback: ReactNode;
}

/**
 * Client half of the protected-route gate. The proxy already requires the refresh cookie;
 * this waits for the session to be confirmed so signed-in content never renders for a guest.
 */
export function RequireAuth({ children, fallback }: RequireAuthProps) {
  const status = useAuthStore((state) => state.status);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === "anonymous") {
      router.replace(loginPathFor(pathname, window.location.search));
    }
  }, [status, router, pathname]);

  if (status === "authenticated") return children;

  if (status === "unavailable") {
    return (
      <ErrorState
        title="We couldn't confirm your session"
        description="ORÈ CARE is unreachable right now. You're still signed in — try again in a moment."
        onRetry={() => void bootstrapSession()}
      />
    );
  }

  return fallback;
}

/** Sends a customer who is already signed in away from the sign-in pages. */
export function GuestGate({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(safeNextPath(readNextParam()));
    }
  }, [status, router]);

  return children;
}
