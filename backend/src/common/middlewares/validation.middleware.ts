import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';

import { AppError } from '../errors/AppError.js';

export type RequestPart = 'params' | 'query' | 'body';

export type RequestSchemas = Partial<Record<RequestPart, z.ZodType>>;

export type ValidatedRequestData = Partial<Record<RequestPart, unknown>>;

export interface ValidationIssue {
  location: RequestPart;
  path: string;
  message: string;
}

declare global {
  namespace Express {
    interface Request {
      validated?: ValidatedRequestData;
    }
  }
}

const REQUEST_PARTS: readonly RequestPart[] = ['params', 'query', 'body'];

/**
 * Express middleware that validates request params, query, or body against Zod schemas.
 * Coerced and validated data is stored on `req.validated` for type-safe consumption.
 */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, _res, next) => {
    const validated: ValidatedRequestData = {};
    const issues: ValidationIssue[] = [];

    for (const part of REQUEST_PARTS) {
      const schema = schemas[part];
      if (!schema) continue;

      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
        if (part === 'body') {
          req.body = result.data;
        }
      } else {
        issues.push(
          ...result.error.issues.map((issue) => ({
            location: part,
            path: issue.path.join('.'),
            message: issue.message,
          })),
        );
      }
    }

    if (issues.length > 0) {
      next(AppError.validation(issues, 'Request validation failed'));
      return;
    }

    req.validated = validated;
    next();
  };
}

/** Alias for `validate` */
export const validateRequest = validate;

/**
 * Accesses parsed and validated data stored on `req.validated`.
 */
export function getValidated<TData>(req: Request, part: RequestPart): TData {
  if (!req.validated || !(part in req.validated)) {
    throw new Error(`Request ${part} was not validated. Ensure validate({ ${part}: schema }) is applied to this route.`);
  }
  return req.validated[part] as TData;
}
