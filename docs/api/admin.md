# ORÈ CARE — Admin Backend Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented (backend only, no UI)  
**Date:** 2026-09-28  
**Base Path:** `/api/admin` (also mounted under `/api/v1/admin`)  
**Security:** Bearer JWT access token **and** role `ADMIN` or `SUPER_ADMIN` on every endpoint  

---

## 1. Overview

The Admin module is the back-office API for the future dashboard. It is split into feature sub-modules, each with its own controller, service and repository:

```
backend/src/modules/admin/
├── admin.module.ts        # wiring (createAdminModule)
├── admin.routes.ts        # single router: auth + role guard + validation + Swagger
├── admin.validation.ts    # Zod schemas (UUIDs, pagination, statuses, product data)
├── admin.types.ts         # response DTOs
├── admin.utils.ts         # pagination, slug and number helpers
├── dashboard/   products/   categories/   brands/   orders/
└── users/       inventory/  reviews/      analytics/
```

Existing modules are reused instead of duplicating business rules:

| Admin sub-module | Reuses |
|---|---|
| `orders` | `OrdersService.getAllOrders`, `getOrderDetails`, `confirmOrder`, `updateOrderStatus` |
| `inventory` | `InventoryService.adjustStock`, `getVariantMovements` |
| `reviews` | `ReviewsService.moderateReview` (refreshes product rating) |
| `dashboard` | `OrdersService.getAllOrders` (recent orders) |

No schema changes and no new tables were introduced.

---

## 2. Permissions

| Caller | Result |
|---|---|
| No / invalid token | `401 UNAUTHORIZED` |
| `CUSTOMER` | `403 FORBIDDEN` on every admin route (no data is read) |
| Suspended admin | `403` (rejected by the auth middleware) |
| `ADMIN`, `SUPER_ADMIN` | Allowed |

The role check runs **before** validation, so customers never receive validation details.

User status changes have extra rules:

| Actor | May activate / suspend |
|---|---|
| `ADMIN` | `CUSTOMER` accounts only |
| `SUPER_ADMIN` | `CUSTOMER` and `ADMIN` accounts |
| Anyone | Never their own account, never a `SUPER_ADMIN` |

Suspending a user also revokes all of their active refresh tokens.

**Data exposure:** user endpoints never return `passwordHash`, OTPs or tokens. Review endpoints expose only the reviewer's `id` and `fullName`.

---

## 3. Common Conventions

- Success envelope: `{ "success": true, "message": "...", "data": ... }`
- List endpoints accept `page` (default 1) and `limit` (default 20, max 100) and return
  `{ items, pagination: { page, limit, total, totalPages } }`.
- All `:id` / `:variantId` params must be UUIDs; otherwise `422 VALIDATION_ERROR`.
- Money is returned as numbers (EGP), e.g. `350.5`.
- Deletes are **soft deletes** (`deletedAt` is set); history such as orders remains intact.

| Status | Meaning |
|---|---|
| 400 | Business rule violated (unknown reference, cycle, negative stock...) |
| 401 / 403 | Authentication / authorization failure |
| 404 | Resource not found (or soft-deleted) |
| 409 | Conflict (slug / SKU / name taken, resource still in use, invalid order transition, stock race) |
| 422 | Request validation error |

---

## 4. Dashboard API

### `GET /api/admin/dashboard`

```json
{
  "totals": {
    "users": 42,
    "orders": 10,
    "revenue": 1500.5,
    "pendingOrders": 3,
    "deliveredOrders": 5,
    "lowStockVariants": 2
  },
  "currency": "EGP",
  "lowStock": [
    { "variantId": "…", "sku": "SERUM-30", "productId": "…", "productName": "Serum", "quantityOnHand": 2, "lowStockThreshold": 5 }
  ],
  "recentOrders": [ { "id": "…", "orderNumber": "ORE-20260928-…", "status": "PENDING", "totalAmount": 250, "currency": "EGP", "itemCount": 2, "paymentStatus": "PENDING", "placedAt": "…" } ]
}
```

| Field | Definition |
|---|---|
| `users` | Non-deleted `CUSTOMER` accounts |
| `orders` | All orders (any status) |
| `revenue` | Sum of `totalAmount` for `DELIVERED` + `PICKED_UP` orders |
| `lowStockVariants` | Active variants of non-deleted products with `quantityOnHand <= lowStockThreshold`, or no inventory record |
| `lowStock` | Up to 10 of those variants, lowest stock first |
| `recentOrders` | Latest 5 orders |

### `GET /api/admin/analytics`

Query: `from`, `to` (ISO dates, optional, `from <= to`), `top` (1–50, default 10).

```json
{
  "range": { "from": null, "to": null },
  "salesSummary": {
    "completedOrders": 4, "revenue": 1000, "averageOrderValue": 250, "itemsSold": 9,
    "ordersByStatus": { "DELIVERED": 3, "PICKED_UP": 1, "CANCELLED": 2 }
  },
  "topProducts":   [ { "productId": "…", "name": "Serum", "quantitySold": 5, "revenue": 500 } ],
  "topCategories": [ { "categoryId": "…", "name": "Serums", "quantitySold": 8, "revenue": 950 } ],
  "customerStatistics": {
    "totalCustomers": 10, "activeCustomers": 8, "suspendedCustomers": 2,
    "newCustomers": 3, "customersWithOrders": 3, "repeatCustomers": 2
  },
  "skinStatistics": {
    "profiles": 6,
    "concerns":  [ { "id": "…", "code": "DRYNESS", "name": "Dryness", "count": 5 } ],
    "skinTypes": [ { "id": "…", "code": "OILY", "name": "Oily", "count": 6 } ]
  }
}
```

- Sales, top products/categories and repeat customers use completed orders (`DELIVERED`, `PICKED_UP`); the date range filters `placedAt`.
- `ordersByStatus` counts all orders in the range.
- A product in several categories counts towards each category.
- `newCustomers` = customers created within the range (all customers if no range).
- Skin statistics count only the **current** questionnaire answer of each skin profile.

---

## 5. Products

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/products` | List (all statuses). Filters: `search`, `status`, `brandId`, `categoryId`, `includeDeleted` |
| POST | `/api/admin/products` | Create product with variants, images and skin attributes → `201` |
| GET | `/api/admin/products/:id` | Product details |
| PATCH | `/api/admin/products/:id` | Update fields, status, variants, images, relations |
| DELETE | `/api/admin/products/:id` | Soft delete: `deletedAt` set, `status = ARCHIVED`, `isFeatured = false` |

### Create body

```json
{
  "brandId": "uuid",
  "name": "Hydra Boost Serum",
  "slug": "hydra-boost-serum",
  "shortDescription": "…", "description": "…", "howToUse": "…", "ingredients": "…",
  "keyIngredient": "Hyaluronic acid",
  "status": "DRAFT",
  "isFeatured": false,
  "categoryIds": ["uuid"], "skinTypeIds": ["uuid"], "skinConcernIds": ["uuid"], "beautyGoalIds": ["uuid"],
  "images": [ { "url": "https://cdn.example.com/1.jpg", "altText": "Front", "isPrimary": true } ],
  "variants": [ { "sku": "HBS-30", "sizeValue": 30, "sizeUnit": "ML", "price": 350, "compareAtPrice": 420, "isActive": true } ]
}
```

Rules:

- `slug` is optional; it is generated from a latin `name`. An Arabic-only name requires an explicit slug (`400`).
- `variants`: 1–50 with unique SKUs. `price` > 0 with at most 2 decimals, and `compareAtPrice` > `price`.
- `images`: up to 10 http(s) URLs, at most one `isPrimary`. When none is marked, the first image becomes primary. `sortOrder` follows array order.
- Brand, categories, skin types, concerns and goals must exist (`400` with `details.missing`).
- Slug or SKU already used → `409`.
- `publishedAt` is set the first time a product becomes `ACTIVE`.
- Stock is **not** set here. Use the inventory adjust endpoint.

### Update semantics (`PATCH`)

- Every field is optional, but at least one is required.
- `categoryIds`, `skinTypeIds`, `skinConcernIds`, `beautyGoalIds` and `images` **replace** the current set when sent.
- `variants` is an upsert list:
  - An item with `id` updates that variant, which must belong to this product (`400` otherwise).
  - An item without `id` creates a new variant.
  - Existing variants missing from the list are **deactivated** (`isActive = false`), never deleted, because orders reference them.
- Renaming keeps the current slug unless a new `slug` is sent.

---

## 6. Categories & Brands

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/categories` | Filters: `search`, `parentId`, `isActive` |
| POST | `/api/admin/categories` | `{ name, slug?, parentId?, description?, imageUrl?, sortOrder?, isActive? }` |
| GET | `/api/admin/categories/:id` | |
| PATCH | `/api/admin/categories/:id` | Rejects unknown parents and hierarchy cycles (`400`) |
| DELETE | `/api/admin/categories/:id` | Soft delete. `409` if it still has sub-categories |
| GET | `/api/admin/brands` | Filters: `search`, `isActive` |
| POST | `/api/admin/brands` | `{ name, slug?, logoUrl?, bannerUrl?, tagline?, description?, sortOrder?, isActive? }` |
| GET | `/api/admin/brands/:id` | |
| PATCH | `/api/admin/brands/:id` | |
| DELETE | `/api/admin/brands/:id` | Soft delete. `409` if it still has non-deleted products |

Responses include `productCount` (and `childCount` for categories). Duplicate slug or name → `409`.

---

## 7. Orders

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/orders` | Filters: `status`, `search` (order number / customer name / phone), `from`, `to`. Adds `statusCounts` |
| GET | `/api/admin/orders/:id` | Full order details |
| PATCH | `/api/admin/orders/:id/status` | `{ "status": "CONFIRMED" \| "PREPARING" \| "OUT_FOR_DELIVERY" \| "DELIVERED", "note"? }` |

- `CONFIRMED` calls `OrdersService.confirmOrder`, which confirms a `PENDING` order and deducts stock (`409` on insufficient stock).
- Other statuses call `OrdersService.updateOrderStatus`, which enforces `CONFIRMED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. Invalid transitions return `409` with `currentStatus` and `allowedNextStatus`.
- Status history and payment/delivery side-effects are handled by the Orders module.

---

## 8. Users

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/users` | Filters: `search` (name/phone/email), `status`, `role` (default `CUSTOMER`) |
| GET | `/api/admin/users/:id` | Profile, address count, skin-profile flag, completed-order stats |
| PATCH | `/api/admin/users/:id/status` | `{ "status": "ACTIVE" \| "SUSPENDED" }` (see permission rules in §2) |

```json
{
  "id": "…", "fullName": "Sara Hassan", "phoneE164": "+2010…", "email": "…",
  "role": "CUSTOMER", "status": "ACTIVE", "orderCount": 3, "lastLoginAt": null, "createdAt": "…",
  "phoneVerifiedAt": "…",
  "profile": { "avatarUrl": null, "gender": "FEMALE", "dateOfBirth": null },
  "addressCount": 2, "hasSkinProfile": true,
  "orderStats": { "completedOrders": 2, "totalSpent": 870 }
}
```

---

## 9. Inventory

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/inventory` | Variant stock list. Filters: `search` (SKU / product name), `lowStock=true` |
| GET | `/api/admin/inventory/:variantId/movements` | Movement history (paginated) |
| PATCH | `/api/admin/inventory/:variantId/adjust` | `{ "quantity": 10, "movementType": "RESTOCK" \| "ADJUSTMENT" \| "RETURN", "note"? }` |

Adjustments are recorded with the admin as `performedBy`. The Inventory module rules apply: stock never goes negative, inactive or archived variants are rejected, and concurrent changes return `409`.

---

## 10. Reviews

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/reviews` | Filters: `status` (`PUBLISHED`/`HIDDEN`), `productId`, `rating` |
| PATCH | `/api/admin/reviews/:id/status` | `{ "status": "PUBLISHED" \| "HIDDEN" }` |

Changing the status recalculates the product's `ratingAvg` and `ratingCount` in the same transaction, since hidden reviews are excluded.

---

## 10a. Abandoned carts

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/carts/abandoned` | Paginated; `search` by customer name, phone or email. Requires `CARTS_VIEW` |
| GET | `/api/admin/carts/abandoned/:id` | One abandoned cart with items, totals and coupon; `404` when not abandoned now. Requires `CARTS_VIEW` |

Definition, timer rules and response shapes: [abandoned-carts.md](./abandoned-carts.md).

---

## 11. Tests

`backend/tests/modules/admin/`:

| File | Covers |
|---|---|
| `admin-access.test.ts` | 401/403 on all 28 routes, suspended admin, ADMIN & SUPER_ADMIN allowed, dashboard stats |
| `admin-catalog.test.ts` | Product create/update/variants/images/soft delete, category & brand CRUD, conflicts, validation |
| `admin-operations.test.ts` | Order list/details/status via Orders module, user management & permission rules, inventory, review moderation |
| `admin-analytics.test.ts` | Sales summary, top products/categories, customer and skin statistics, date range |
| `admin-abandoned-carts.test.ts` | Abandoned-cart timer rules, one-hour boundary, eligibility, list/detail contract, `CARTS_VIEW` |

---

## 12. Not Implemented (future)

- Order cancellation by admins, payments management, coupons/deals administration.
- Dashboard UI (frontend).
