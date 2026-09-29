export const ErrorCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * Custom application error class representing expected operational failures.
 * Encapsulates HTTP status codes, machine-readable error codes, and optional context details.
 */
export class AppError extends Error {
  public readonly isOperational = true;

  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details?: unknown): AppError {
    return new AppError(400, ErrorCode.BAD_REQUEST, message, details);
  }

  static validation(details: unknown, message = 'Request validation failed'): AppError {
    return new AppError(422, ErrorCode.VALIDATION_ERROR, message, details);
  }

  static unauthorized(message = 'Authentication required', details?: unknown): AppError {
    return new AppError(401, ErrorCode.UNAUTHORIZED, message, details);
  }

  static forbidden(message = 'You do not have permission to perform this action', details?: unknown): AppError {
    return new AppError(403, ErrorCode.FORBIDDEN, message, details);
  }

  static notFound(message = 'Resource not found', details?: unknown): AppError {
    return new AppError(404, ErrorCode.NOT_FOUND, message, details);
  }

  static conflict(message = 'Resource already exists', details?: unknown): AppError {
    return new AppError(409, ErrorCode.CONFLICT, message, details);
  }

  static unprocessableEntity(message = 'Unprocessable entity', details?: unknown): AppError {
    return new AppError(422, ErrorCode.UNPROCESSABLE_ENTITY, message, details);
  }

  static tooManyRequests(message = 'Too many requests, please try again later', details?: unknown): AppError {
    return new AppError(429, ErrorCode.TOO_MANY_REQUESTS, message, details);
  }

  static internal(message = 'An unexpected internal server error occurred', details?: unknown): AppError {
    return new AppError(500, ErrorCode.INTERNAL_ERROR, message, details);
  }

  static serviceUnavailable(message = 'Service temporarily unavailable', details?: unknown): AppError {
    return new AppError(503, ErrorCode.SERVICE_UNAVAILABLE, message, details);
  }
}
