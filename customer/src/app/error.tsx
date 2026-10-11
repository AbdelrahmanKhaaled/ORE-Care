"use client";

import { useEffect } from "react";

import { Logo } from "@/components/brand/logo";
import { ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="bg-splash flex min-h-svh flex-col items-center justify-center gap-6 px-6">
      <Logo size="md" href="/" />
      <ErrorState
        title="This page didn't load"
        description="Something unexpected happened on our side. Please try again."
        onRetry={retry}
        action={
          <ButtonLink href="/" variant="outline">
            Back to home
          </ButtonLink>
        }
      />
    </main>
  );
}
