# ORÈ CARE — API Contract Audit

**Date:** 2026-09-28  
**Base paths:** `/api/<module>` and `/api/v1/<module>` (`API_PREFIX`).

## Global envelope

Success (`sendSuccess`):

```json
{ "success": true, "message": "...", "data": {} }
```

Error (`errorHandler`):

```json
{
  "success": false,
  "message": "...",
  "code": "VALIDATION_ERROR",
  "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [] },
  "errors": [{ "path": "field", "message": "..." }]
}
```

`errors` is added only for validation. Zod failures become **422** `VALIDATION_ERROR`. Unknown routes use the not-found middleware. Malformed JSON becomes **400**. Body over 1mb becomes **413**. Prisma `P2002` becomes **409**. Prisma `P2025` becomes **404**. Status ≥ 500 is logged; in production the client sees a generic internal message (`exposeInternalErrors` is false when `NODE_ENV=production`).

## Auth

| Method | Path | Auth | Success |
|---|---|---|---|
| POST | `/api/auth/request-otp` | Public | 200 |
| POST | `/api/auth/verify-otp` | Public | 200 existing, 201 new user |
| POST | `/api/auth/admin/login` | Public | 200 |
| POST | `/api/auth/refresh` | Public (refresh token in body) | 200 |
| POST | `/api/auth/logout` | Public | 200 |

## Customer

| Method | Path | Auth | Success | Pagination |
|---|---|---|---|---|
| GET | `/api/users/me` | Customer | 200 | — |
| PATCH | `/api/users/me` | Customer | 200 | — |
| GET/POST | `/api/users/addresses` | Customer | 200 / 201 | — |
| PATCH/DELETE | `/api/users/addresses/:id` | Customer | 200 | — |
| PATCH | `/api/users/addresses/:id/default` | Customer | 200 | — |
| GET | `/api/catalog/categories` | Public | 200 | — |
| GET | `/api/catalog/categories/:slug` | Public | 200 | — |
| GET | `/api/catalog/brands` | Public | 200 | — |
| GET | `/api/catalog/brands/:slug` | Public | 200 | — |
| GET | `/api/catalog/products` | Public | 200 | `{ items, pagination }` |
| GET | `/api/catalog/products/:slug` | Public | 200 | — |
| GET | `/api/inventory/variants/:variantId` | Any authenticated user | 200 | stock of a public variant only |
| GET/POST/PATCH/DELETE | `/api/cart` and `/api/cart/items/:id` | Customer | 200 | — |
| DELETE | `/api/cart/clear` | Customer | 200 | — |
| GET/POST/DELETE | `/api/wishlist` and `/api/wishlist/items/:productId` | Customer | 200 | — |
| POST | `/api/orders` | Customer | 201 | — |
| GET | `/api/orders` | Customer | 200 | `{ items, pagination }` |
| GET | `/api/orders/:id` | Customer (own) or admin | 200 | — |
| DELETE | `/api/orders/:id` | Customer | 200 | cancel PENDING |
| GET | `/api/skin-profile/skin-types` | Public | 200 | lookup |
| GET | `/api/skin-profile/concerns` | Public | 200 | lookup |
| GET | `/api/skin-profile/goals` | Public | 200 | lookup |
| GET/POST/PATCH | `/api/skin-profile` | Customer | 200 / 201 / 200 | — |
| POST/GET | `/api/skin-analysis` | Customer | 201 / 200 | list paginated |
| GET | `/api/skin-analysis/:id` | Customer (own) | 200 | — |
| GET | `/api/recommendations` | Customer | 200 | `{ items, pagination }` |
| POST | `/api/reviews/products/:productId` | Customer | 201 | — |
| PATCH/DELETE | `/api/reviews/:id` | Customer (own) | 200 | — |
| GET | `/api/reviews/me` | Customer | 200 | paginated |
| GET | `/api/products/:productId/reviews` | Public | 200 | paginated |
| GET | `/api/products/:productId/rating-summary` | Public | 200 | — |
| GET | `/api/notifications` | Customer | 200 | paginated |
| GET | `/api/notifications/unread-count` | Customer | 200 | `{ unreadCount }` |
| PATCH | `/api/notifications/:id/read` | Customer | 200 | — |
| PATCH | `/api/notifications/read-all` | Customer | 200 | `{ updatedCount }` |

## Admin (`/api/admin`, role ADMIN or SUPER_ADMIN)

| Method | Path | Success |
|---|---|---|
| GET | `/dashboard` | 200 |
| GET | `/analytics` | 200 |
| GET/POST | `/products` | 200 / 201 |
| GET/PATCH/DELETE | `/products/:id` | 200 |
| GET/POST | `/categories`, `/brands` | 200 / 201 |
| GET/PATCH/DELETE | `/categories/:id`, `/brands/:id` | 200 |
| GET | `/orders`, `/orders/:id` | 200 |
| PATCH | `/orders/:id/status` | 200 |
| GET | `/users`, `/users/:id` | 200 |
| PATCH | `/users/:id/status` | 200 |
| GET | `/inventory` | 200 paginated |
| GET | `/inventory/:variantId/movements` | 200 paginated |
| PATCH | `/inventory/:variantId/adjust` | 200 |
| GET | `/reviews` | 200 paginated |
| PATCH | `/reviews/:id/status` | 200 |

List query names are `page` (default 1) and `limit` (default 20, max 100). Pagination object is `{ page, limit, total, totalPages }`.

A second admin surface remains on the orders module: `GET /api/orders/admin/all`, `PATCH /api/orders/:id/confirm`, `PATCH /api/orders/:id/status`. Same service, same role guard. The frontend should call `/api/admin/orders`.

## Consistency

| Topic | Result |
|---|---|
| Success status for create | 201 on register, product, category, brand, order, review, skin profile, skin analysis |
| Delete | 200 with a message, not 204 |
| Updates | PATCH, not PUT |
| Ids | UUID params. Public catalog uses `slug`. Reviews on a product use `:productId` |
| Money | Numbers in JSON (services convert Prisma `Decimal`) |
| Validation | 422 across modules that use `validate()` |
| Naming | Plural resources, kebab-case paths (`skin-profile`, `skin-analysis`, `unread-count`) |

## Contract gaps (documented, not changed)

| Gap | Severity |
|---|---|
| No `GET` for cities or areas, while address create requires `areaId` | High for the address form |
| Checkout always sets delivery fee and discount to 0 and payment to cash on delivery | Medium |
| No coupon, deal, banner, or pickup endpoints | Medium (schema only) |
| Order status changes do not create a notification | Medium |
| Admin cannot set `PICKED_UP` or `READY_FOR_PICKUP` | Low |
| Swagger on admin routes is summary-level; request bodies for product create are not fully expanded | Low |
