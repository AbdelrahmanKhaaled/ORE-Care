# ORÈ CARE — Architecture Audit

**Date:** 2026-09-28  
**Scope:** `backend/src` feature modules. Inspection only; no redesign.

## Verdict

The backend follows one feature-module shape consistently. Layers are respected. Business rules for orders, stock, and review ratings live in one service each and are reused by Admin. No circular module imports were found.

## Module shape

Every feature under `src/modules/` is wired the same way:

| File | Responsibility |
|---|---|
| `*.routes.ts` | Router, `validate()`, auth/role middleware, Swagger comments |
| `*.controller.ts` | Read validated input, call the service, `sendSuccess` |
| `*.service.ts` | Business rules and `AppError` |
| `*.repository.ts` | Prisma queries and transactions |
| `*.validation.ts` | Zod schemas |
| `*.types.ts` | Response DTOs |
| `*.module.ts` | `createXModule({ database, ...deps })` returns `{ router, service, ... }` |

`src/app.ts` constructs modules and injects services that other modules need:

- Cart and Orders receive `inventoryModule.service`.
- Admin receives `ordersModule.service`, `inventoryModule.service`, and `reviewsModule.service`.

Shared HTTP behaviour lives in `src/common/` (auth, roles, validation, `AppError`, error handler, `sendSuccess`).

## Layering checks

| Check | Result |
|---|---|
| Services import Express `req`/`res` or call `prisma` directly | None found |
| Controllers contain business rules | No. They pass validated input to services |
| Repositories own queries | Yes. Multi-step writes go through `runInTransaction` |
| Routes own middleware | Yes. Role checks are on the router, not inside services (except Admin user-status rules, which depend on the actor and belong in the service) |

Admin is one module with nine sub-folders (`dashboard`, `products`, `categories`, `brands`, `orders`, `users`, `inventory`, `reviews`, `analytics`). Each sub-folder still has controller, service, and repository. One router (`admin.routes.ts`) applies `authenticate` and `requireRole('ADMIN','SUPER_ADMIN')` once.

## Reuse (no duplicated transitions)

| Rule | Single owner | Admin |
|---|---|---|
| Order confirm + stock deduction | `OrdersService.confirmOrder` | `PATCH /api/admin/orders/:id/status` with `CONFIRMED` |
| Later order statuses | `OrdersService.updateOrderStatus` | same status endpoint |
| Stock adjust / movements | `InventoryService` | `/api/admin/inventory/...` |
| Hide/publish a review and refresh `ratingAvg` | `ReviewsService.moderateReview` | `PATCH /api/admin/reviews/:id/status` |

Customer order routes also expose admin actions (`GET /api/orders/admin/all`, `PATCH /api/orders/:id/confirm`, `PATCH /api/orders/:id/status`) behind `requireRole`. Those call the same `OrdersService`. They are a second HTTP surface, not a second implementation.

## Dependency direction

```
app.ts
  ├─ inventory  ← cart, orders
  ├─ orders     ← admin
  ├─ reviews    ← admin
  └─ notifications (not called by other modules yet)
```

No module imports another module's repository. Cross-module use is through injected services. No import cycle between feature modules.

## Inconsistencies (not defects)

| Item | Severity | Note |
|---|---|---|
| `isUniqueConstraintError` copied in several services | Low | Same P2002 check. A shared helper would remove the copies. Not worth a refactor now. |
| Pagination math copied (`skip/take`, `totalPages`) | Low | Admin uses `admin.utils.ts`. Other modules inline the same formula. |
| Stub files in `src/common` (`app-error.ts`, `not-found.middleware.ts`, `api-response.ts`, `validate-request.middleware.ts`) | Low | One-line re-exports or leftovers beside the real files (`AppError.ts`, `notFound.middleware.ts`, `response.ts`, `validation.middleware.ts`). |
| Health module uses `validateRequest` while every other module uses `validate` | Low | Both exist. Behaviour is the same. |
| `NotificationsService.notify()` is never called by Orders | Medium | The provider seam is correct. Order status changes do not create inbox rows yet. |

## What was not changed

No modules were added or split. The stub files were left in place.
