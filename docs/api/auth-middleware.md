# ORÈ CARE — Authentication Middleware & Authorization Guards

**Document Version:** 1.0.0  
**Status:** Approved & Implemented  
**Date:** 2026-09-28  
**Scope:** Express HTTP Authentication & Role-Based Access Control (RBAC)  
**Security:** Stateless JWT Access Tokens + Database Active Status Check + Granular RBAC  

---

## 1. Overview & Architecture

The ORÈ CARE backend enforces a two-tier perimeter security architecture for all private and protected endpoints:

1. **Authentication Middleware (`authenticate` / `requireAuth`)**:
   - Inspects incoming HTTP requests for standard `Authorization: Bearer <jwt-access-token>` headers.
   - Cryptographically verifies the JWT signature and expiration.
   - Validates that the referenced user identity exists in the database and is in an `ACTIVE` state (not deleted or suspended).
   - Augments the Express `Request` object with strongly typed user context (`req.user`).

2. **Authorization Guards (`requireRole` / `authorize`)**:
   - Evaluates the authenticated user's assigned role (`CUSTOMER`, `ADMIN`, `SUPER_ADMIN`) against route-specific authorization policies.
   - Denies unauthorized access with standard HTTP `403 Forbidden` (`FORBIDDEN`) errors.

---

## 2. Authentication & Authorization Flow

```mermaid
flowchart TD
    A[Incoming HTTP Request] --> B{Authorization Header Present?}
    B -- No --> C[Throw 401 AppError: Authentication token is required]
    B -- Yes --> D{Starts with 'Bearer '?}
    D -- No --> E[Throw 401 AppError: Invalid authorization format]
    D -- Yes --> F[Extract Access Token]
    F --> G[Verify JWT Signature & Expiration via verifyToken]
    G -- Invalid / Expired --> H[Throw 401 AppError: Invalid or Expired Token]
    G -- Valid Payload --> I[Lookup User in Database by userId]
    I -- Not Found or Soft Deleted --> J[Throw 401 AppError: User not found]
    I -- Status == 'SUSPENDED' --> K[Throw 403 AppError: Account suspended]
    I -- Active User Found --> L[Attach Context to req.user]
    L --> M{Is Route Protected by requireRole?}
    M -- No --> N[Proceed to Route Controller]
    M -- Yes --> O{req.user.role in Allowed Roles?}
    O -- No --> P[Throw 403 AppError: Forbidden]
    O -- Yes --> N
```

---

## 3. Strongly Typed Request Context

The Express `Request` interface is globally extended in `backend/src/common/types/auth.types.ts`:

```typescript
import type { Request } from 'express';
import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  phoneE164?: string;
  email?: string | null;
  status?: UserStatus;
  fullName?: string;
}

export interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
```

### Attached Context (`req.user`):

When `authenticate` succeeds, downstream controllers have direct access to `req.user`:

```json
{
  "id": "01923e38-1234-7abc-8901-abcdef012345",
  "role": "CUSTOMER",
  "phoneE164": "+201012345678",
  "email": "customer@example.com",
  "status": "ACTIVE",
  "fullName": "Sarah Mohamed"
}
```

---

## 4. Standardized Error Handling

All security rejections utilize the centralized `AppError` system:

| Condition | HTTP Status | Error Code | Response Message |
|---|---|---|---|
| Missing `Authorization` header | `401 Unauthorized` | `UNAUTHORIZED` | `"Authentication token is required"` |
| Non-Bearer header scheme | `401 Unauthorized` | `UNAUTHORIZED` | `"Invalid authorization format. Expected 'Bearer <token>'"` |
| Malformed or invalid JWT | `401 Unauthorized` | `UNAUTHORIZED` | `"Invalid token"` |
| Expired JWT access token | `401 Unauthorized` | `UNAUTHORIZED` | `"Token has expired"` |
| User does not exist or soft-deleted | `401 Unauthorized` | `UNAUTHORIZED` | `"User not found"` |
| User account is `SUSPENDED` | `403 Forbidden` | `FORBIDDEN` | `"Your account has been suspended"` |
| Insufficient role permissions | `403 Forbidden` | `FORBIDDEN` | `"You do not have permission to access this resource"` |

---

## 5. Usage Examples

### 5.1 Basic Protected Route (Any Authenticated User)

Protects an endpoint so that any valid customer or administrator can access their profile:

```typescript
import { Router } from 'express';
import { authenticate } from '@/common/middlewares/auth.middleware.js';

const router = Router();

router.get('/me', authenticate, (req, res) => {
  // req.user is guaranteed to exist and be populated
  res.json({
    success: true,
    user: req.user,
  });
});
```

### 5.2 Single Role Authorization Guard

Restricts an administrative operation to users with the `ADMIN` role:

```typescript
import { Router } from 'express';
import { authenticate } from '@/common/middlewares/auth.middleware.js';
import { requireRole } from '@/common/middlewares/role.middleware.js';

const router = Router();

router.post(
  '/admin/categories',
  authenticate,
  requireRole('ADMIN'),
  categoryController.createCategory
);
```

### 5.3 Multi-Role Authorization Guard

Allows access to staff members who possess either `ADMIN` or `SUPER_ADMIN` privileges:

```typescript
import { Router } from 'express';
import { authenticate } from '@/common/middlewares/auth.middleware.js';
import { requireRole } from '@/common/middlewares/role.middleware.js';

const router = Router();

// Accessible by both ADMIN and SUPER_ADMIN
router.get(
  '/admin/inventory',
  authenticate,
  requireRole('ADMIN', 'SUPER_ADMIN'),
  inventoryController.getInventoryStatus
);

// Restricted exclusively to SUPER_ADMIN
router.delete(
  '/admin/settings/reset',
  authenticate,
  requireRole('SUPER_ADMIN'),
  settingsController.resetSystemSettings
);
```

### 5.4 Composing with Validation Middlewares

Pipelines can seamlessly chain schema validation with authentication and authorization:

```typescript
import { Router } from 'express';
import { authenticate } from '@/common/middlewares/auth.middleware.js';
import { requireRole } from '@/common/middlewares/role.middleware.js';
import { validateBody } from '@/common/middlewares/validation.middleware.js';
import { updateProfileSchema } from './user.validation.js';
import { userController } from './user.controller.js';

const router = Router();

router.patch(
  '/users/profile',
  authenticate,
  validateBody(updateProfileSchema),
  userController.updateProfile
);
```

---

## 6. Dependency Injection & Unit Testing

The middleware factory `createAuthMiddleware({ prisma })` supports database client injection:

- In production runtime, `authenticate` uses the global Prisma singleton (`@/database/prisma.js`).
- In isolated unit/integration tests, `createAuthMiddleware` accepts an in-memory mock Prisma client, running tests with zero network or database dependencies.
