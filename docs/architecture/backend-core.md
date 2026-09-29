# ORÈ CARE — Backend Core Infrastructure Architecture

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Scope:** Express.js Core, Middlewares, Errors, Utilities, Configuration, Prisma Access  

---

## 1. Architectural Overview

The ORÈ CARE backend is built on **Node.js (v22+)** with **Express.js (v5)**, using strict **TypeScript (ESM-only)**, **Prisma 7 ORM**, **Zod** schema validation, and **MySQL 8.0**. It follows a **Feature-Based Modular Architecture** where each domain module (Health, Auth, Products, Orders, etc.) owns its routes, controllers, services, repositories, and validation schemas, while leveraging shared infrastructure located in `src/common/` and `src/config/`.

```
backend/src/
├── app.ts                  # Express application factory & global pipeline
├── server.ts               # HTTP bootstrap & graceful shutdown lifecycle
├── common/
│   ├── errors/
│   │   ├── AppError.ts     # Custom operational error class with status & codes
│   │   └── errorHandler.ts # Centralized Express error handler
│   ├── middlewares/
│   │   ├── validation.middleware.ts    # Zod request validation
│   │   ├── notFound.middleware.ts      # 404 unmapped route handler
│   │   └── requestLogger.middleware.ts # Sanitized request/response logging
│   ├── utils/
│   │   ├── jwt.ts          # Access & refresh token signing & verification
│   │   ├── password.ts     # Scrypt password hashing & timing-safe compare
│   │   ├── response.ts     # Unified API response builders
│   │   ├── uuid.ts         # RFC 9562 UUID v7 generator & validator
│   │   └── logger.ts       # Structured console logger
│   └── types/              # Cross-cutting TypeScript interfaces
├── config/
│   ├── env.ts              # Zod environment variable parser & validator
│   ├── cors.ts             # Secure origin & header CORS configuration
│   ├── swagger.ts          # OpenAPI 3.0 JSDoc spec builder
│   └── app-info.ts         # Package metadata extractor
├── database/
│   └── prisma.ts           # Global singleton Prisma Client with connection pool
└── modules/
    └── health/             # Health & readiness diagnostics
```

---

## 2. Express Middleware Pipeline

The HTTP request pipeline in [`backend/src/app.ts`](../../backend/src/app.ts) executes in a strict deterministic order:

```mermaid
graph TD
    A["HTTP Request"] --> B["Security Headers (helmet)"]
    B --> C["CORS Middleware (cors.ts)"]
    C --> D["Request Logger (requestLogger.middleware.ts)"]
    D --> E["Body Parsers (express.json & urlencoded)"]
    E --> F{"Route Match?"}
    F -->|"/api/health"| G["Core Health Check"]
    F -->|"/api/docs"| H["Swagger UI"]
    F -->|"/api/v1/*"| I["Zod Validation (validation.middleware.ts)"]
    I --> J["Module Controllers & Services"]
    J --> K["Success Response (response.ts)"]
    F -->|No Match| L["Not Found Handler (notFound.middleware.ts)"]
    L --> M["Error Handler (errorHandler.ts)"]
    J -->|Exception Thrown| M
    M --> N["Standardized Error JSON (4xx / 5xx)"]
```

### Key Middleware Stages
1. **Security Headers (`helmet`):** Removes `X-Powered-By`, enforces HSTS, DNS prefetch control, and clickjacking protection.
2. **CORS (`cors.ts`):** Validates origin against `env.CORS_ORIGINS`, enforces allowed headers, methods, and credentials.
3. **Request Logger (`requestLogger.middleware.ts`):** Logs method, URL, status code, and latency in milliseconds. Automatically masks sensitive keys (`password`, `token`, `otp`, `authorization`, `cookie`).
4. **Body Parsers:** Parses JSON payloads bounded by a strict `1mb` size limit to defend against memory exhaustion attacks.
5. **Route Execution:** Dispatches request to the matched feature module.
6. **Error Handler (`errorHandler.ts`):** Catches all synchronous and asynchronous errors forwarded via `next(err)`.

---

## 3. Error Handling Strategy

### 3.1 The `AppError` Primitive
Operational errors expected during normal application runtime are instantiated using [`AppError`](../../backend/src/common/errors/AppError.ts):

```typescript
import { AppError } from '@/common/errors/AppError.js';

// Examples
throw AppError.notFound('Product not found');
throw AppError.conflict('Email is already registered');
throw AppError.unauthorized('Invalid authentication credentials');
throw AppError.badRequest('Cart item quantity exceeds stock');
```

### 3.2 Centralized `errorHandler`
[`backend/src/common/errors/errorHandler.ts`](../../backend/src/common/errors/errorHandler.ts) intercepts all failures and maps them to clean HTTP responses:
- **`AppError`:** Preserves explicit HTTP status code (`statusCode`), machine-readable code (`code`), and contextual details.
- **`ZodError`:** Automatically translates into HTTP `422 Unprocessable Entity` with an array of field-level validation errors.
- **`SyntaxError` (Malformed JSON):** Maps to HTTP `400 Bad Request`.
- **Prisma Known Errors (`P2002`, `P2025`):** Translates database constraint codes into HTTP `409 Conflict` or `404 Not Found`.
- **Unexpected Runtime Errors:** Maps to HTTP `500 Internal Server Error`. In production (`NODE_ENV === 'production'`), error details and stack traces are suppressed to prevent internal information leakage.

---

## 4. API Response Convention

All endpoints follow a unified response envelope defined in [`backend/src/common/utils/response.ts`](../../backend/src/common/utils/response.ts).

### 4.1 Success Response Envelope
```json
{
  "success": true,
  "message": "Operation completed successfully",
  "data": { ... }
}
```

Usage in controllers:
```typescript
import { sendSuccess } from '@/common/utils/response.js';

sendSuccess(res, { user }, 'Profile retrieved successfully', 200);
```

### 4.2 Error Response Envelope
```json
{
  "success": false,
  "message": "Human-readable explanation",
  "code": "MACHINE_READABLE_CODE",
  "error": {
    "code": "MACHINE_READABLE_CODE",
    "message": "Human-readable explanation",
    "details": { ... }
  },
  "errors": [ ... ]
}
```

Usage in controllers/middlewares:
```typescript
import { sendError } from '@/common/utils/response.js';

sendError(res, 'Invalid coupon code', 'COUPON_INVALID', 400);
```

---

## 5. Configuration & Environment Management

Environment configuration is strictly managed through [`backend/src/config/env.ts`](../../backend/src/config/env.ts) using Zod:

1. **Fail-Fast Bootstrapping:** If any required variable (`DATABASE_URL`, `JWT_ACCESS_SECRET`, etc.) is missing or malformed, the process immediately halts with a readable breakdown of all validation issues before starting the HTTP listener.
2. **Type-Safe Access:** Modules import the immutable, pre-validated `env` object:
   ```typescript
   import { env } from '@/config/env.js';
   console.log(env.PORT, env.JWT_ACCESS_EXPIRES_IN);
   ```
3. **Driver Connection Pooling:** Configured in `prisma.ts` with explicit connection limits (`10`) and short acquire timeouts (`5000ms`) to fail fast when MySQL is unreachable.

---

## 6. Prisma Access & Singleton Strategy

Database access is strictly encapsulated via [`backend/src/database/prisma.ts`](../../backend/src/database/prisma.ts):

1. **Development Hot-Reload Safety:** During development with `node --watch` or `tsx`, process reloads can instantiate redundant Prisma Clients, exhausting MySQL connection pools. We bind the client instance to `globalThis`:
   ```typescript
   const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
   export const prisma: PrismaClient = globalForPrisma.prisma ?? createPrismaClient();
   if (env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
   ```
2. **Driver Adapter:** Connects via `@prisma/adapter-mariadb` using MariaDB driver pooling over raw MySQL sockets.
3. **Graceful Teardown:** During server shutdown (`SIGINT`, `SIGTERM`), `server.close()` invokes `disconnectPrisma()`, cleanly closing active connections before exiting.
