import type { Response } from 'express';

export interface ApiSuccessResponse<TData> {
  success: true;
  message: string;
  data: TData;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  message: string;
  code: string;
  error?: ApiErrorBody;
}

export type ApiResponse<TData> = ApiSuccessResponse<TData> | ApiErrorResponse;

/**
 * Sends a standardized successful JSON API response.
 */
export function sendSuccess<TData>(
  res: Response,
  data: TData,
  message = 'Operation completed successfully',
  statusCode = 200,
): Response {
  const body: ApiSuccessResponse<TData> = {
    success: true,
    message,
    data,
  };
  return res.status(statusCode).json(body);
}

/**
 * Sends a standardized error JSON API response.
 */
export function sendError(
  res: Response,
  message: string,
  code = 'ERROR',
  statusCode = 400,
  details?: unknown,
): Response {
  const body: ApiErrorResponse = {
    success: false,
    message,
    code,
    error: {
      code,
      message,
      ...(details !== undefined && { details }),
    },
  };
  return res.status(statusCode).json(body);
}
