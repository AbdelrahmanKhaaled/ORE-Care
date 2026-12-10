import type { CorsOptions } from 'cors';

/**
 * Builds a secure CORS configuration based on allowed origin list.
 * Supports credentials, standard HTTP methods, and standard headers.
 */
export function createCorsOptions(allowedOrigins: string[]): CorsOptions {
  return {
    origin: (requestOrigin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, or server-to-server)
      if (!requestOrigin) {
        return callback(null, true);
      }

      if (allowedOrigins.includes(requestOrigin) || allowedOrigins.includes('*')) {
        return callback(null, true);
      }

      return callback(new Error(`CORS error: Origin ${requestOrigin} is not allowed`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Idempotency-Key'],
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'Idempotency-Replayed'],
    maxAge: 86400, // 24 hours preflight cache
  };
}
