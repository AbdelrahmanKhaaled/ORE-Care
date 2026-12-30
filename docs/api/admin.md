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
├── dashboard/   products/   categories/   brands/   branches/   orders/
└── users/       inventory/  reviews/      analytics/   carts/
```

Existing modules are reused instead of duplicating business rules:

| Admin sub-module | Reuses |
|---|---|
| `orders` | `OrdersService.getAllOrders`, `getOrderDetails`, `confirmOrder`, `updateOrderStatus` |
| `inventory` | `InventoryService.getProductMovements` (reservation history); stock lists are read directly |
| `reviews` | `ReviewsService.moderateReview` (refreshes product rating) |
| `dashboard` | `OrdersService.getAllOrders` (recent orders) |

INBUCO ERP is the source of truth: products, brands, categories, branches, prices and stock are **read-only** here. Only local product enrichment (how to use, ingredients, key ingredient, featured flag, tags, skin attributes) can be edited. There is no `ProductVariant`: every line is a product.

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
- All `:id` / `:productId` params must be UUIDs; otherwise `422 VALIDATION_ERROR`.
- Money is returned as numbers (EGP), e.g. `350.5`.
- Deletes are **soft deletes** (`deletedAt` is set); history such as orders remains intact.

| Status | Meaning |
|---|---|
| 400 | Business rule violated (unknown reference, cycle, negative stock...) |
| 401 / 403 | Authentication / authorization failure |
| 404 | Resource not found (or soft-deleted) |
| 409 | Conflict (invalid order transition, stock race) |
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
    "lowStockProducts": 2
  },
  "currency": "EGP",
  "lowStock": [
    { "productId": "…", "productName": "Serum", "sku": "SERUM-30", "erpAvailable": 4, "reservedQuantity": 2, "sellable": 2, "lowStockThreshold": 5 }
  ],
  "recentOrders": [ { "id": "…", "orderNumber": "ORE-20260928-…", "status": "PENDING", "totalAmount": 250, "currency": "EGP", "itemCount": 2, "paymentStatus": "PENDING", "placedAt": "…" } ]
}
```

| Field | Definition |
|---|---|
| `users` | Non-deleted `CUSTOMER` accounts |
| `orders` | All orders (any status) |
| `revenue` | Sum of `totalAmount` for `DELIVERED` + `PICKED_UP` orders |
| `lowStockProducts` | ACTIVE, non-deleted products with `sellable <= lowStockThreshold` (`sellable = max(0, erpAvailable - reservedQuantity)`), or no inventory record |
| `lowStock` | Up to 10 of those products, lowest stock first (`sku` may be `null`) |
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

## 5. Products (ERP owned, read-only + local enrichment)

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/products` | List (all statuses). Filters: `search` (name AR/EN, SKU, barcode, slug, ERP id), `status` (`ACTIVE`/`ARCHIVED`), `brandId`, `categoryId`, `includeDeleted` |
| GET | `/api/admin/products/:id` | Product details (ERP fields, price, availability, branch stock, enrichment) |
| PATCH | `/api/admin/products/:id` | Update **local enrichment only** (`PRODUCTS_UPDATE`) |

Removed (INBUCO owns the data): `POST /api/admin/products`, `DELETE /api/admin/products/:id`, status changes, variants and image management. Authorised admins get `404` for these routes.

List/detail fields: `erpExternalId`, `name`/`nameAr`/`nameEn`, `sku`, `barcode`, `status`, `brand` (nullable), `categories`, `price`/`regularPrice`/`salePrice`/`compareAtPrice`/`onSale`/`currency` (shared pricing rule: `price = salePrice ?? regularPrice`), `availability { erpAvailable, reservedQuantity, sellable, lowStockThreshold, stockStatus }`, `erpUpdatedAt`, `erpSyncedAt`. The detail adds `erpPrice`, VAT fields, size, `descriptionAr/En`, images (read-only), `tags`, skin attributes and `branches [{ branchId, name, erpAvailable }]`. Exact shapes: [inbuco-phase1-design.md](../implementation/inbuco-phase1-design.md#catalog--admin-api-contract-as-implemented).

### Enrichment body (`PATCH`)

```json
{
  "howToUse": "…", "ingredients": "…", "keyIngredient": "Niacinamide",
  "isFeatured": true,
  "tags": ["Hydrating", "Vegan"],
  "skinTypeIds": ["uuid"], "skinConcernIds": ["uuid"], "beautyGoalIds": ["uuid"]
}
```

- At least one field is required; the schema is strict, so any other key (name, sku, barcode, prices, brand, categories, images, status, variants...) returns `422`.
- `tags` (names, max 30) and the skin attribute ids **replace** the current set when sent. Unknown skin attribute ids return `400` with `details.missing`.
- Soft-deleted products return `404`.

---

## 6. Categories, Brands & Branches (ERP owned, read-only)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/admin/categories` | Hierarchy via `parentId`/`parent`. Filters: `search` (name AR/EN, slug), `parentId`, `isActive` |
| GET | `/api/admin/categories/:id` | |
| GET | `/api/admin/brands` | Filters: `search`, `isActive` |
| GET | `/api/admin/brands/:id` | |
| GET | `/api/admin/branches` | ERP branches (not paginated). Requires `ORDERS_VIEW` **or** `INVENTORY_VIEW` |

Categories return `erpExternalId`, `erpCode`, `name`/`nameAr`/`nameEn`, `productCount`, `childCount`, `erpUpdatedAt`. Brands return `productCount`. Branches return `id, erpExternalId, code, name, nameAr, nameEn, isDefault, address, district, city, phone, latitude, longitude, isActive, erpSyncedAt`.

Create/update/delete endpoints for categories and brands were removed; brands are derived from ERP product data and categories come from the ERP hierarchy.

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
| GET | `/api/admin/users/:id/skin-profile` | A customer's skin answers. Needs `SKIN_PROFILES_VIEW`; every view is audited. See [Phase 02 API contracts](../skin-intelligence/phase-02/PHASE_02_API_CONTRACTS.md) |
| GET, PUT, POST | `/api/admin/skin-routine/*` | Structure of skin routines and a trial run. See [Phase 03 API contracts](../skin-intelligence/phase-03/PHASE_03_API_CONTRACTS.md#8-dashboard) |
| GET, PUT, POST | `/api/admin/recommendations/*` | Settings, trial run, status and refresh of recommendations. See [Phase 04 API contracts](../skin-intelligence/phase-04/PHASE_04_API_CONTRACTS.md#7-dashboard) |
| GET, POST | `/api/admin/skin-intelligence/*` | Overview, analytics, health, tasks and exports of skin intelligence. See [skin-intelligence-admin.md](skin-intelligence-admin.md) |
| GET | `/api/admin/products`, `/api/admin/audit-logs` | New filters `skinTypeId`, `routineStepId`, `withdrawnBy`, `excludedBecause`, and `area`. See [Phase 05 API contracts](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md#10-changes-to-existing-dashboard-endpoints) |
| PATCH | `/api/admin/users/:id/status` | `{ "status": "ACTIVE" \| "SUSPENDED" }` (see permission rules in §2) |

```json
{
  "id": "…", "fullName": "Sara Hassan", "phoneE164": "+2010…", "email": "…",
  "role": "CUSTOMER", "status": "ACTIVE", "orderCount": 3, "lastLoginAt": null, "createdAt": "…",
  "phoneVerifiedAt": "…",
  "profile": { "avatarUrl": null, "gender": "FEMALE", "dateOfBirth": null },
  "addressCount": 2, "hasSkinProfile": true, "skinProfile": null,
  "orderStats": { "completedOrders": 2, "totalSpent": 870 }
}
```

`skinProfile` is always `null`; it stays only for older clients.

---

## 9. Inventory (ERP stock, read-only)

| Method | Path | Description |
|---|---|---|
| GET | `/api/admin/inventory` | Product stock list. Filters: `search` (name AR/EN, SKU, barcode), `lowStock=true` (sellable at or below threshold, ACTIVE products), `stockStatus=low\|out` |
| GET | `/api/admin/inventory/:productId/movements` | Product stock summary plus paginated reservation history |

Rows: `{ productId, name, sku, barcode, imageUrl, erpAvailable, reservedQuantity, sellable, lowStockThreshold, isLowStock, stockStatus, status, branches: [{ branchId, name, erpAvailable }], erpSyncedAt }`. `erpAvailable` is set by the ERP synchronisation, `reservedQuantity` by local orders, and `sellable = max(0, erpAvailable - reservedQuantity)`.

Movement history only contains local reservations (`SALE` reserves, `ORDER_CANCELLED` releases). The manual adjust endpoint (`PATCH /api/admin/inventory/:variantId/adjust`) was removed because INBUCO owns stock.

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
| `admin-access.test.ts` | 401/403 on all admin routes, removed write routes return 404, suspended admin, ADMIN & SUPER_ADMIN allowed, dashboard stats and low-stock catalog display |
| `admin-catalog.test.ts` | Read-only ERP products/categories/brands, brand-less products, enrichment-only edit and rejection of ERP-owned fields, ERP branches list |
| `admin-operations.test.ts` | Order list/details/status via Orders module, user management & permission rules, product-based inventory, review moderation |
| `admin-analytics.test.ts` | Sales summary, top products/categories, customer and skin statistics, date range |
| `admin-abandoned-carts.test.ts` | Abandoned-cart timer rules, one-hour boundary, eligibility, list/detail contract, `CARTS_VIEW` |

---

## 12. Not Implemented (future)

- Order cancellation by admins, payments management, coupons/deals administration.
- Dashboard UI (frontend).
