"use client";

import Link from "next/link";
import { ShieldAlertIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/errors";
import { buttonVariants } from "@/design-system/components/buttons";

/** Same access-denied look as the feature gates (reviews, inventory, users, analytics). */
export function AccessDenied({
  title = "You don't have access to this page",
  description = "Ask a super admin to grant the permission this page needs.",
  home,
}: {
  title?: string;
  description?: string;
  /** A page the admin can open instead, if any. */
  home?: { href: string; title: string };
}) {
  return (
    <EmptyState
      icon={ShieldAlertIcon}
      title={title}
      description={description}
      action={
        home ? (
          <Link href={home.href} className={buttonVariants({ variant: "outline", size: "sm" })}>
            Go to {home.title}
          </Link>
        ) : undefined
      }
    />
  );
}
