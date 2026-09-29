# ORÈ CARE — Security Audit

**Date:** 2026-09-28  
**Scope:** authentication, authorization, IDOR, sensitive fields.  
**Fixes in this phase:** confirmed issues only. Schema was not changed.

## Verdict

Customer and admin boundaries hold. Resource access is scoped by the authenticated user id. One confirmed token-confusion issue was fixed. Remaining items are hardening, not open IDOR or role-escalation bugs.

## Customer authentication

| Step | Behaviour | Result |
|---|---|---|
| `POST /api/auth/request-otp` | Normalizes EG numbers to E.164, stores SHA-256 of the code, 5 minute expiry, 5 attempts | Pass |
| OTP delivery | `OTP_PROVIDER` only allows `mock`. Production boot refuses `OTP_PROVIDER=mock` (`env.ts`) | Pass for this phase |
| `POST /api/auth/verify-otp` | Latest unconsumed OTP, expiry, attempt cap, then register or login | Pass |
| New user | Role forced to `CUSTOMER`, `phoneVerifiedAt` set, empty password hash | Pass |
| Suspended user | `403` before tokens are issued | Pass |
| Access JWT | `generateAccessToken`, default 15 minutes, secret min 32 chars | Pass |
| Refresh | SHA-256 lookup, rotation, reuse of a revoked token revokes every session for that user | Pass |
| Logout | Revokes the presented refresh token. Missing token is a no-op | Pass |

`mockOtp` is returned only when `NODE_ENV !== 'production'`.

## Admin authentication

| Step | Behaviour | Result |
|---|---|---|
| `POST /api/auth/admin/login` | Email lookup. Non-admin and unknown email both return the same `401` (no user enumeration) | Pass |
| Password | scrypt + `timingSafeEqual`. Empty or non-scrypt hash returns false | Pass |
| Suspended admin | `403` | Pass |
| Audit | `AdminAuditLog` row `ADMIN_LOGIN` | Pass |
| Admin routes | `authenticate` then `requireRole('ADMIN','SUPER_ADMIN')` on the whole `/api/admin` router | Pass |
| Customer token on `/api/admin/*` | `403`, and list queries are not executed | Covered by `admin-access.test.ts` |
| Suspended token on any protected route | Auth middleware returns `403` after a DB status check | Covered by `auth.middleware.test.ts` |
| Invalid / expired JWT | `401` | Covered by `auth.middleware.test.ts` |

User status changes cannot target the caller, cannot target `SUPER_ADMIN`, and `ADMIN` cannot change another `ADMIN`. Suspension revokes active refresh tokens.

## Fixes applied in this audit

### 1. Refresh token accepted as an access token (fixed)

`JWT_REFRESH_SECRET` is optional. When it is unset, refresh tokens are signed with `JWT_ACCESS_SECRET`. The auth middleware only checked the signature, so a 30-day refresh token could be sent as `Authorization: Bearer` and would pass.

Fix:

- `generateAccessToken` sets `tokenType: 'access'`.
- `generateRefreshToken` sets `tokenType: 'refresh'`.
- `createAuthMiddleware` rejects any payload whose `tokenType` is not `access` (including old tokens with no type).

Regression tests: `tests/common/auth.middleware.test.ts`.

### 2. OTP digits from `Math.random` (fixed)

The non-mock branch used `Math.random()`. The mock provider is the only allowed provider today, so the branch never runs, but it will run when a real provider is added.

Fix: `crypto.randomInt(100000, 1000000)` in `auth.service.ts`.

## IDOR and isolation

Checked in services (not only in routes):

| Resource | Rule |
|---|---|
| Cart item update/delete | `item.cart.userId !== userId` → not found |
| Wishlist remove | delete is scoped by `userId` + `productId` |
| Address get/update/delete | `existing.userId !== userId` → not found |
| Order details | non-admin sees only `order.userId === actor.id`; mismatch is 404 |
| Order cancel | same, and only `PENDING` |
| Checkout address | `address.userId !== userId` → 404 |
| Skin analysis session | `session.userId !== userId` → 404 |
| Review update/delete | `review.userId !== userId` → 404 |
| Notification read | `notification.userId !== userId` → 404 |
| Profile update body | no `role`, `status`, or `passwordHash` field on the schema |

Profile responses do not include `passwordHash`. Admin user responses do not select it. Public reviews expose a short display name, not email or phone. Admin review list exposes reviewer `id` and `fullName` only.

## Role escalation

- OTP registration hard-codes `CUSTOMER`.
- Admin login rejects any other role before the password check result is distinguished.
- `requireRole` runs after `authenticate`.
- Admin user update cannot assign a role; it only sets `ACTIVE` or `SUSPENDED` inside the matrix above.

## Remaining recommendations (not changed)

| Item | Severity | Why it was left |
|---|---|---|
| No rate limit on `request-otp`, `verify-otp`, or `admin/login` | Medium | Needs a shared limiter and a store. Not a logic bug. Add before a public deploy. |
| Refresh rotation is two writes (insert new, revoke old) without one transaction | Medium | A crash between them can leave two live refresh tokens. Add a transaction in a later pass. |
| `JWT_REFRESH_SECRET` still optional | Low | Token type now blocks the confusion. Still set a distinct secret in production. |
| `errorHandler` may attach Prisma `meta` on P2002 | Low | Can include a column name. Not credentials. |
| Admin login does not itself check `deletedAt` | Low | Middleware rejects the resulting access token on every protected route. |
| Logout does not require the access token | Low | Possession of the refresh token is the credential being revoked. |
| Order admin routes also live under `/api/orders/...` | Low | They use the same `requireRole` guard. Prefer `/api/admin` from the frontend. |
