# ORÈ CARE — Inventory Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/inventory` (also mounted under `/api/v1/inventory`)  
**Security:** Bearer JWT Access Token (`authenticate` middleware required on all endpoints)  

---

## 1. Overview

The **Inventory Module** manages stock availability of product variants and records every quantity change as an immutable movement history entry.

It uses the existing Prisma models only — no schema changes:

| Model | Usage |
|---|---|
| `ProductVariant` | Existence and status validation (`isActive`, parent `Product.status`, `Product.deletedAt`) |
| `Inventory` | Current stock per variant (`quantityOnHand`, `lowStockThreshold`) — 1:1 with variant |
| `InventoryMovement` | Audit trail of every stock change (`type`, `quantityDelta`, `quantityAfter`, `performedBy`, `orderId`, `note`) |

Out of scope: product management, cart, orders, payments, admin UI.

---

## 2. Endpoints Summary

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/inventory/variants/:variantId` | Stock availability of a variant | Authenticated |
| `PATCH` | `/api/inventory/variants/:variantId/adjust` | Manual stock change (RESTOCK / ADJUSTMENT / RETURN) | `ADMIN`, `SUPER_ADMIN` |
| `GET` | `/api/inventory/variants/:variantId/movements` | Paginated movement history | `ADMIN`, `SUPER_ADMIN` |

All `:variantId` values must be valid UUIDs; otherwise the API returns `422 VALIDATION_ERROR`.

---

## 3. Endpoint Specifications

### 3.1 Get Variant Inventory (`GET /api/inventory/variants/:variantId`)

#### Request
```http
GET /api/inventory/variants/01923e38-1234-7abc-8901-abcdef012345
Authorization: Bearer <jwt-access-token>
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Inventory retrieved successfully",
  "data": {
    "variantId": "01923e38-1234-7abc-8901-abcdef012345",
    "quantityOnHand": 10,
    "lowStockThreshold": 5,
    "inStock": true
  }
}
```

- A variant that has no `Inventory` record yet is reported with `quantityOnHand: 0`, `lowStockThreshold: 5`, `inStock: false`.
- Variants that are inactive, or whose product is not `ACTIVE` or is soft-deleted, return `404` so their stock is never exposed.

#### Errors
| Status | Code | Reason |
|---|---|---|
| `401` | `UNAUTHORIZED` | Missing / invalid token |
| `404` | `NOT_FOUND` | Variant does not exist or is not publicly available |
| `422` | `VALIDATION_ERROR` | `variantId` is not a UUID |

---

### 3.2 Adjust Stock (`PATCH /api/inventory/variants/:variantId/adjust`)

#### Request
```http
PATCH /api/inventory/variants/01923e38-1234-7abc-8901-abcdef012345/adjust
Authorization: Bearer <admin-jwt-access-token>
Content-Type: application/json
```

```json
{
  "quantity": 15,
  "movementType": "RESTOCK",
  "note": "Supplier delivery #1042"
}
```

| Field | Type | Rules |
|---|---|---|
| `quantity` | integer | Non-zero, `|quantity| ≤ 1,000,000`. Must be **positive** for `RESTOCK` and `RETURN`. For `ADJUSTMENT` it is a **signed delta** (e.g. `-4` removes 4 units). |
| `movementType` | string | `RESTOCK` \| `ADJUSTMENT` \| `RETURN` |
| `note` | string? | 1–255 characters |

Correction example (remove 4 damaged units):
```json
{ "quantity": -4, "movementType": "ADJUSTMENT", "note": "Damaged in warehouse" }
```

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Stock adjusted successfully",
  "data": {
    "inventory": {
      "variantId": "01923e38-1234-7abc-8901-abcdef012345",
      "quantityOnHand": 25,
      "lowStockThreshold": 5,
      "inStock": true
    },
    "movement": {
      "id": "01923e40-aaaa-7bbb-8ccc-dddddddddddd",
      "variantId": "01923e38-1234-7abc-8901-abcdef012345",
      "type": "RESTOCK",
      "quantityDelta": 15,
      "quantityAfter": 25,
      "orderId": null,
      "performedBy": "01923e11-0000-7000-8000-000000000001",
      "note": "Supplier delivery #1042",
      "createdAt": "2026-09-28T13:20:00.000Z"
    }
  }
}
```

`performedBy` is always the ID of the authenticated admin who made the change.

#### Errors
| Status | Code | Reason |
|---|---|---|
| `400` | `BAD_REQUEST` | Resulting stock would be negative, or the variant is inactive / archived / deleted |
| `401` | `UNAUTHORIZED` | Missing / invalid token |
| `403` | `FORBIDDEN` | Caller is not `ADMIN` / `SUPER_ADMIN` |
| `404` | `NOT_FOUND` | Variant does not exist |
| `409` | `CONFLICT` | Inventory was modified concurrently — retry the request |
| `422` | `VALIDATION_ERROR` | Invalid body or `variantId` |

---

### 3.3 Variant Movement History (`GET /api/inventory/variants/:variantId/movements`)

#### Request
```http
GET /api/inventory/variants/01923e38-1234-7abc-8901-abcdef012345/movements?page=1&limit=20
Authorization: Bearer <admin-jwt-access-token>
```

| Query | Default | Rules |
|---|---|---|
| `page` | `1` | integer ≥ 1 |
| `limit` | `20` | integer 1–100 |

#### Response (`200 OK`)
```json
{
  "success": true,
  "message": "Inventory movements retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923e40-aaaa-7bbb-8ccc-dddddddddddd",
        "variantId": "01923e38-1234-7abc-8901-abcdef012345",
        "type": "RESTOCK",
        "quantityDelta": 15,
        "quantityAfter": 25,
        "orderId": null,
        "performedBy": "01923e11-0000-7000-8000-000000000001",
        "note": "Supplier delivery #1042",
        "createdAt": "2026-09-28T13:20:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

Items are sorted newest first. History is available for any existing variant (including inactive ones).

---

## 4. Movement Types

Uses the existing Prisma enum `InventoryMovementType`:

| Type | Effect | Source |
|---|---|---|
| `RESTOCK` | `+quantity` | Admin via adjust endpoint |
| `RETURN` | `+quantity` | Admin via adjust endpoint |
| `ADJUSTMENT` | `±quantity` (signed manual correction) | Admin via adjust endpoint |
| `SALE` | `−quantity` | Internal only (`InventoryService.applyStockMovement`) — for the future Orders module |
| `ORDER_CANCELLED` | `+quantity` | Internal only (`InventoryService.applyStockMovement`) — for the future Orders module |

`SALE` and `ORDER_CANCELLED` are rejected by the adjust endpoint (`422`); they can only be applied from backend code, where `orderId` can be linked to the movement.

---

## 5. Business Rules

1. **Variant validation** — the variant must exist. Stock changes are rejected for inactive variants and for archived or deleted products. Variants of `DRAFT` products may be stocked before launch.
2. **Availability visibility** — stock is exposed only for active variants of `ACTIVE`, non-deleted products.
3. **No negative stock** — any change resulting in `quantityOnHand < 0` is rejected (`400`). For `SALE`, selling more than available returns `409 CONFLICT` with `{ available, requested }` details.
4. **Atomicity** — the inventory update and the `InventoryMovement` insert run inside one Prisma interactive transaction; if either fails, nothing is persisted.
5. **Concurrency safety** — the quantity update is conditional on the value read inside the transaction (`WHERE quantity_on_hand = <read value>`). If another operation changed the stock in between, the request fails with `409` instead of silently overwriting it.
6. **Lazy inventory records** — if a variant has no `Inventory` row, it is created with quantity `0` on its first stock movement.
7. **Full audit trail** — every quantity change creates an `InventoryMovement` with `quantityDelta`, `quantityAfter`, `performedBy` (authenticated admin ID for manual changes), optional `orderId` and `note`.

---

## 6. Security

- All routes require a valid Bearer token (`401` otherwise); suspended or deleted users are rejected by the `authenticate` middleware.
- Stock modification and movement history require `requireRole('ADMIN', 'SUPER_ADMIN')`; `CUSTOMER` receives `403`.
- The role check runs before body validation, so non-admins cannot probe validation rules.
- Responses contain only the documented fields — no product internals or user details besides the `performedBy` ID (admin-only endpoints).
