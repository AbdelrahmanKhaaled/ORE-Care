import type { RequestHandler } from 'express';
import { AppError } from '../errors/AppError.js';

/**
 * Fallback middleware invoked when no route matches the incoming HTTP request.
 * Passes a standardized 404 AppError to the centralized error handler.
 */
export const notFoundMiddleware: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
};

export const notFoundHandler = notFoundMiddleware;
