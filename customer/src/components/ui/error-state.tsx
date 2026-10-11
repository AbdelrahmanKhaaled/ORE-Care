"use client";

import { CloudOff, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

interface ErrorStateProps {
  title?: string;
  description?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  action?: ReactNode;
  className?: string;
}

export function ErrorState({
  title = "Something went wrong",
  description = "We couldn't load this right now. Please try again.",
  onRetry,
  retrying,
  action,
  className,
}: ErrorStateProps) {
  return (
    <EmptyState
      icon={CloudOff}
      tone="danger"
      title={title}
      description={description}
      className={className}
      action={
        <>
          {onRetry ? (
            <Button onClick={onRetry} loading={retrying}>
              {retrying ? null : <RotateCcw aria-hidden="true" />}
              Try again
            </Button>
          ) : null}
          {action}
        </>
      }
    />
  );
}
