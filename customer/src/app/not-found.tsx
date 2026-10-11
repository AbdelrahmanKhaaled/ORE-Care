import { SearchX } from "lucide-react";
import type { Metadata } from "next";

import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="bg-splash flex min-h-svh flex-col items-center justify-center gap-4 px-6">
      <Logo size="md" href="/" />
      <EmptyState
        icon={SearchX}
        title="We couldn't find that page"
        description="The link may be outdated, or this part of the store is still on its way."
        action={
          <>
            <ButtonLink href="/">Back to home</ButtonLink>
            <ButtonLink href="/account" variant="outline">
              My account
            </ButtonLink>
          </>
        }
      />
    </main>
  );
}
