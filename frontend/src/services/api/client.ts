import { api } from "@/services/api";
import { ApiError } from "@/types/api-error";

export interface ApiResponseEnvelope<T> {
  success: boolean;
  data: T;
  message?: string;
  statusCode?: number;
}

/**
 * Normalizes HTTP requests and unwraps backend envelopes.
 */
export async function get<T>(url: string, params?: Record<string, unknown>): Promise<T> {
  try {
    const response = await api.get<ApiResponseEnvelope<T>>(url, { params });
    return response.data.data !== undefined ? response.data.data : (response.data as unknown as T);
  } catch (error) {
    throw normalizeError(error);
  }
}

export async function post<T>(url: string, body?: unknown): Promise<T> {
  try {
    const response = await api.post<ApiResponseEnvelope<T>>(url, body);
    return response.data.data !== undefined ? response.data.data : (response.data as unknown as T);
  } catch (error) {
    throw normalizeError(error);
  }
}

export async function patch<T>(url: string, body?: unknown): Promise<T> {
  try {
    const response = await api.patch<ApiResponseEnvelope<T>>(url, body);
    return response.data.data !== undefined ? response.data.data : (response.data as unknown as T);
  } catch (error) {
    throw normalizeError(error);
  }
}

export async function put<T>(url: string, body?: unknown): Promise<T> {
  try {
    const response = await api.put<ApiResponseEnvelope<T>>(url, body);
    return response.data.data !== undefined ? response.data.data : (response.data as unknown as T);
  } catch (error) {
    throw normalizeError(error);
  }
}

export async function del<T>(url: string, params?: Record<string, unknown>, body?: unknown): Promise<T> {
  try {
    const response = await api.delete<ApiResponseEnvelope<T>>(url, { params, data: body });
    return response.data.data !== undefined ? response.data.data : (response.data as unknown as T);
  } catch (error) {
    throw normalizeError(error);
  }
}

/** Sends `multipart/form-data`; axios sets the boundary header from the FormData body. */
export async function upload<T>(
  url: string,
  body: FormData,
  options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}
): Promise<T> {
  try {
    const response = await api.post<ApiResponseEnvelope<T>>(url, body, {
      signal: options.signal,
      onUploadProgress: (event) => {
        if (options.onProgress && event.total) options.onProgress(Math.round((event.loaded / event.total) * 100));
      },
    });
    return response.data.data;
  } catch (error) {
    throw normalizeError(error);
  }
}

function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (typeof error === "object" && error !== null && "status" in error && "message" in error) {
    return error as ApiError;
  }
  return new ApiError(
    error instanceof Error ? error.message : "An unexpected error occurred",
    500,
    "UNKNOWN_ERROR"
  );
}
