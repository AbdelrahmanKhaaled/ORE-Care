"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { withNext } from "@/features/auth/lib/auth-routes";
import { safeNextPath } from "@/lib/safe-redirect";

const subscribeNoop = () => () => {};

/** Link between the auth pages that keeps the visitor's `?next=` destination. */
export function AuthSwitchLink({
  href,
  children,
}: {
  href: "/login" | "/signup" | "/forgot-password";
  children: string;
}) {
  const next = useSyncExternalStore(
    subscribeNoop,
    () => safeNextPath(new URLSearchParams(window.location.search).get("next"), ""),
    () => "",
  );

  return (
    <Link href={withNext(href, next || undefined)} className="font-semibold text-brand-600 hover:text-brand-700 hover:underline">
      {children}
    </Link>
  );
}
