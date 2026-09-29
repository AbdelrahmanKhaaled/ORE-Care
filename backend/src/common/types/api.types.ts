import type { ErrorCode } from '@/common/errors/app-error.js';

export interface ApiSuccessResponse<TData> {
  success: true;
  data: TData;
}

export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  success: false;
  error: ApiErrorBody;
}

export type ApiResponse<TData> = ApiSuccessResponse<TData> | ApiErrorResponse;
