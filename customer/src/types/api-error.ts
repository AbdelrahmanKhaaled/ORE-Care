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
  /** Machine-readable context such as `{ available, requested }` on an insufficient-stock conflict. */
  readonly details: unknown;

  constructor(message: string, status: number, code = "REQUEST_FAILED", errors: FieldError[] = [], details?: unknown) {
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

    return new ApiError(message, status, code, readFieldErrors(envelope.errors), envelope.error?.details);
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export const NETWORK_ERROR_MESSAGE = "We couldn't reach ORÈ CARE. Check your connection and try again.";

/** The message shown to customers; never a stack trace or raw HTTP text. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (isApiError(error)) return error.status === 0 ? NETWORK_ERROR_MESSAGE : error.message;
  return fallback;
}
