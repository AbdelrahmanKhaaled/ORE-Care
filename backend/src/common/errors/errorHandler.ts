import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

import { AppError, ErrorCode } from './AppError.js';
import { logger } from '../utils/logger.js';

interface BodyParserError extends Error {
  type?: string;
  status?: number;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return error instanceof Error && typeof (error as BodyParserError).type === 'string';
}

interface PrismaKnownError extends Error {
  code: string;
  meta?: Record<string, unknown>;
}

function isPrismaKnownError(error: unknown): error is PrismaKnownError {
  return (
    error instanceof Error &&
    typeof (error as PrismaKnownError).code === 'string' &&
    (error as PrismaKnownError).code.startsWith('P')
  );
}

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  // Zod schema validation errors
  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return AppError.validation(issues, 'Request validation failed');
  }

  // Body-parser / Express JSON parsing errors
  if (isBodyParserError(error)) {
    if (error.type === 'entity.parse.failed') {
      return AppError.badRequest('Malformed JSON request body');
    }
    if (error.type === 'entity.too.large') {
      return new AppError(413, ErrorCode.BAD_REQUEST, 'Request body is too large');
    }
  }

  // Prisma ORM known errors
  if (isPrismaKnownError(error)) {
    if (error.code === 'P2002') {
      const target = (error.meta?.target as string[])?.join(', ') ?? 'field';
      return AppError.conflict(`A record with this ${target} already exists`, error.meta);
    }
    if (error.code === 'P2025') {
      return AppError.notFound('Requested database record does not exist');
    }
  }

  // Default unexpected internal error
  const message = error instanceof Error ? error.message : 'An unexpected error occurred';
  return AppError.internal(message);
}

export interface ErrorHandlerOptions {
  exposeInternalErrors?: boolean;
}

export function createErrorHandler(options: ErrorHandlerOptions = {}): ErrorRequestHandler {
  const isProduction = process.env.NODE_ENV === 'production';
  const exposeInternalErrors = options.exposeInternalErrors ?? !isProduction;

  return (error: unknown, req, res, _next) => {
    const appError = normalizeError(error);

    if (appError.statusCode >= 500) {
      logger.error(`${req.method} ${req.originalUrl} - 5xx Error:`, error);
    }

    const message =
      appError.code === ErrorCode.INTERNAL_ERROR && !exposeInternalErrors
        ? 'An unexpected error occurred'
        : appError.message;

    const responseBody: Record<string, unknown> = {
      success: false,
      message,
      code: appError.code,
      error: {
        code: appError.code,
        message,
        ...(appError.details !== undefined && { details: appError.details }),
      },
    };

    if (appError.code === ErrorCode.VALIDATION_ERROR && Array.isArray(appError.details)) {
      responseBody.errors = appError.details;
    }

    res.status(appError.statusCode).json(responseBody);
  };
}

export const errorHandler: ErrorRequestHandler = createErrorHandler();
