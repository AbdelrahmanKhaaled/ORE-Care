import Link from "next/link";
import {
  AlertTriangleIcon,
  LockKeyholeIcon,
  SearchXIcon,
  ServerCrashIcon,
  ShieldAlertIcon,
  WifiOffIcon,
  type LucideIcon,
} from "lucide-react";
import { buttonVariants } from "@/design-system/components/buttons";
import { isApiError } from "@/types/api-error";
import { ErrorState } from "./error-state";

export type ApiErrorKind = "unauthorized" | "forbidden" | "notFound" | "network" | "server" | "unknown";

export interface ApiErrorDescription {
  kind: ApiErrorKind;
  status: number;
  title: string;
  message: string;
  icon: LucideIcon;
  tone: "danger" | "warning" | "neutral";
  /** 4xx failures are not fixed by asking again. */
  retryable: boolean;
}

export function describeApiError(error: unknown, resource = "this resource"): ApiErrorDescription {
  const status = isApiError(error) ? error.status : 0;
  const serverMessage = error instanceof Error ? error.message : "";

  if (status === 401) {
    return {
      kind: "unauthorized",
      status,
      title: "Session expired",
      message: "Your session has ended. Sign in again to continue.",
      icon: LockKeyholeIcon,
      tone: "warning",
      retryable: false,
    };
  }
  if (status === 403) {
    return {
      kind: "forbidden",
      status,
      title: "Permission denied",
      message: `Your account does not have access to ${resource}. Ask a super admin to grant the permission.`,
      icon: ShieldAlertIcon,
      tone: "warning",
      retryable: false,
    };
  }
  if (status === 404) {
    return {
      kind: "notFound",
      status,
      title: "Resource unavailable",
      message: `We could not find ${resource}. It may have been removed or archived.`,
      icon: SearchXIcon,
      tone: "neutral",
      retryable: false,
    };
  }
  if (status === 0 || status === 502 || status === 503 || status === 504) {
    return {
      kind: "network",
      status,
      title: "Cannot reach the ORÈ CARE API",
      message: "Check your connection or confirm the API server is running, then try again.",
      icon: WifiOffIcon,
      tone: "danger",
      retryable: true,
    };
  }
  if (status >= 500) {
    return {
      kind: "server",
      status,
      title: "Server error",
      message: "The server could not complete this request. Please try again in a moment.",
      icon: ServerCrashIcon,
      tone: "danger",
      retryable: true,
    };
  }
  return {
    kind: "unknown",
    status,
    title: "Could not load data",
    message: serverMessage || "An unexpected error occurred.",
    icon: AlertTriangleIcon,
    tone: "danger",
    retryable: status < 400 || status >= 500,
  };
}

export interface ApiErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  isRetrying?: boolean;
  /** Human label used in 403/404 copy, e.g. "orders". */
  resource?: string;
  compact?: boolean;
  className?: string;
}

/** Maps an `ApiError` status to the right copy and actions: sign-in, permission, not-found, or retry. */
export function ApiErrorState({ error, onRetry, isRetrying, resource, compact, className }: ApiErrorStateProps) {
  const info = describeApiError(error, resource);

  return (
    <ErrorState
      title={info.title}
      message={info.message}
      icon={info.icon}
      tone={info.tone}
      compact={compact}
      className={className}
      onRetry={info.retryable ? onRetry : undefined}
      isRetrying={isRetrying}
      action={
        info.kind === "unauthorized" ? (
          <Link href="/login" className={buttonVariants({ variant: "primary", size: "sm" })}>
            Sign in
          </Link>
        ) : null
      }
    />
  );
}
