import { publicEnv } from "@/lib/env";
import type { ApiErrorBody, ApiResponse } from "@/types/api";

type QueryValue = string | number | boolean | undefined;

export interface ApiRequestOptions extends Omit<RequestInit, "body"> {
  query?: Record<string, QueryValue>;
  body?: unknown;
  timeoutMs?: number;
}

export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
  }

  static fromBody(status: number, body: ApiErrorBody): ApiClientError {
    return new ApiClientError(body.message, status, body.code, body.details);
  }
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(`${publicEnv.NEXT_PUBLIC_API_URL}/${path.replace(/^\/+/, "")}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Typed wrapper around fetch for the ORÈ CARE API. Resolves with `data` from the success
 * envelope; throws `ApiClientError` for API errors, network failures and timeouts.
 */
export async function apiRequest<TData>(path: string, options: ApiRequestOptions = {}): Promise<TData> {
  const { query, body, timeoutMs = 10_000, headers, signal, ...init } = options;

  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(buildUrl(path, query), {
      ...init,
      signal: combinedSignal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "TimeoutError";
    throw new ApiClientError(
      timedOut ? `Request timed out after ${timeoutMs}ms` : "Unable to reach the ORÈ CARE API",
      0,
      timedOut ? "TIMEOUT" : "NETWORK_ERROR",
    );
  }

  let payload: ApiResponse<TData> | undefined;
  try {
    payload = (await response.json()) as ApiResponse<TData>;
  } catch {
    payload = undefined;
  }

  if (!payload) {
    throw new ApiClientError(`Unexpected non-JSON response (HTTP ${response.status})`, response.status, "INVALID_RESPONSE");
  }

  if (!payload.success) {
    throw ApiClientError.fromBody(response.status, payload.error);
  }

  return payload.data;
}
