export interface FieldError {
  path: string;
  message: string;
}

interface ErrorEnvelope {
  success?: boolean;
  message?: string;
  code?: string;
  errors?: unknown;
  error?: { code?: string; message?: string; details?: unknown };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readFieldErrors(value: unknown): FieldError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item) || typeof item.message !== "string") return [];
    return [{ path: typeof item.path === "string" ? item.path : "", message: item.message }];
  });
}

/** Normalized failure from the ORÈ CARE envelope `{ success: false, message, errors[] }`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[];
  /** Machine-readable context of the failure (`error.details`), e.g. `{ reason: "ERP_ORDER_APPROVAL_REQUIRED" }`. */
  readonly details: Record<string, unknown> | null;

  constructor(
    message: string,
    status: number,
    code = "REQUEST_FAILED",
    errors: FieldError[] = [],
    details: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.details = details;
  }

  static fromBody(status: number, body: unknown): ApiError {
    if (!isRecord(body)) {
      return new ApiError(`Request failed (HTTP ${status})`, status);
    }

    const envelope = body as ErrorEnvelope;
    const message =
      (typeof envelope.message === "string" && envelope.message) ||
      envelope.error?.message ||
      `Request failed (HTTP ${status})`;
    const code =
      (typeof envelope.code === "string" && envelope.code) || envelope.error?.code || "REQUEST_FAILED";

    const details = isRecord(envelope.error?.details) ? (envelope.error.details as Record<string, unknown>) : null;

    return new ApiError(message, status, code, readFieldErrors(envelope.errors), details);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** The `error.details.reason` code of a failed request (e.g. `REFUND_QUANTITY_EXCEEDED`), if the backend sent one. */
export function apiErrorReason(error: unknown): string | null {
  if (!isApiError(error)) return null;
  const reason = error.details?.reason;
  return typeof reason === "string" ? reason : null;
}
