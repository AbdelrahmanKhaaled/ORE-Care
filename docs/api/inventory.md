# ORÈ CARE — Inventory Module API Specification

**Document Version:** 2.0.0  
**Status:** Implemented (INBUCO phase 1)  
**Base Path:** `/api/inventory` (also mounted under `/api/v1/inventory`)  
**Security:** Bearer JWT Access Token (`authenticate` middleware required on all endpoints)  

---

## 1. Overview

INBUCO ERP owns stock. The **Inventory Module** exposes the **sellable** quantity of a product and keeps the local reservation ledger for orders that INBUCO has not yet reflected in its stock. Stock is tracked per **product** (there are no variants).

| Model | Usage |
|---|---|
| `Product` | Existence and status validation (`status = ACTIVE`, `deletedAt = null`) |
| `Inventory` | One row per product: `erpAvailable` (SET only by the ERP synchronisation, equals the sum of the branch rows), `reservedQuantity` (local, the synchronisation never touches it), `lowStockThreshold` |
| `ProductBranchStock` | INBUCO stock of one product in one branch (`productId`, `branchId`, `erpAvailable`) |
| `InventoryMovement` | Audit log of **local reservation changes** (`type`, `quantityDelta`, `quantityAfter`, `performedBy`, `orderId`, `note`) |

**Sellable = `max(0, erpAvailable − reservedQuantity)`.**

There is no manual stock editing: restock, adjustment and return movements were removed because INBUCO owns stock.

---

## 2. Endpoints Summary

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/inventory/products/:productId` | Sellable stock of a product | Authenticated |
| `GET` | `/api/inventory/products/:productId/movements` | Paginated reservation history | `ADMIN`, `SUPER_ADMIN` with `INVENTORY_VIEW` |

All `:productId` values must be valid UUIDs; otherwise the API returns `422 VALIDATION_ERROR`.

**Removed:** `GET /api/inventory/variants/:variantId`, `PATCH /api/inventory/variants/:variantId/adjust` and `GET /api/inventory/variants/:variantId/movements`. Stock adjustment no longer exists; the old paths return `404`.

---

## 3. Endpoint Specifications

### 3.1 Get Product Inventory (`GET /api/inventory/products/:productId`)

```http
GET /api/inventory/products/01923e30-0000-7000-8000-00000000p001
Authorization: Bearer <jwt-access-token>
```

```json
{
  "success": true,
  "message": "Inventory retrieved successfully",
  "data": {
    "productId": "01923e30-0000-7000-8000-00000000p001",
    "quantityOnHand": 10,
    "lowStockThreshold": 5,
    "inStock": true
  }
}
```

- `quantityOnHand` is the **sellable** quantity (ERP stock minus local reservations, never negative). `inStock` is `quantityOnHand > 0`.
- A product without an `Inventory` row is reported with `quantityOnHand: 0`, `lowStockThreshold: 5`, `inStock: false`.
- Products that are not `ACTIVE` or are soft-deleted return `404` so their stock is never exposed.
- `erpAvailable` and `reservedQuantity` are not exposed on this endpoint.

| Status | Code | Condition |
|---|---|---|
| `401` | `UNAUTHORIZED` | Missing/invalid token |
| `404` | `NOT_FOUND` | Product does not exist or is not publicly available |
| `422` | `VALIDATION_ERROR` | `productId` is not a UUID |

### 3.2 Product Movement History (`GET /api/inventory/products/:productId/movements`)

```http
GET /api/inventory/products/01923e30-0000-7000-8000-00000000p001/movements?page=1&limit=20
Authorization: Bearer <admin-token>
```

```json
{
  "success": true,
  "message": "Inventory movements retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923f20-0000-7000-8000-00000000m002",
        "productId": "01923e30-0000-7000-8000-00000000p001",
        "type": "ORDER_CANCELLED",
        "quantityDelta": 2,
        "quantityAfter": 10,
        "orderId": "01923f10-0000-7000-8000-00000000o001",
        "performedBy": "01923e10-0000-7000-8000-00000000u001",
        "note": "Order ORE-20260928-1A2B3C4D cancelled",
        "createdAt": "2026-09-28T14:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 2, "totalPages": 1 }
  }
}
```

Items are newest first. `quantityDelta` is the change of the **sellable** quantity (`SALE` is negative, `ORDER_CANCELLED` positive) and `quantityAfter` is the sellable quantity after the change. History is available for any existing product, including inactive ones.

---

## 4. Movement Types

The `InventoryMovementType` enum keeps its legacy values (it is a DB enum), but the application only creates two:

| Type | Effect | Source |
|---|---|---|
| `SALE` | Reserves stock: `reservedQuantity += quantity`. Fails with `409` when `quantity` exceeds the sellable quantity. | Order creation (`InventoryService.applyStockMovement`) |
| `ORDER_CANCELLED` | Releases a reservation: `reservedQuantity −= quantity`, floored at 0. | Order cancellation |
| `RESTOCK`, `ADJUSTMENT`, `RETURN` | **Not created by any API or service.** `applyStockMovement` rejects them with `400`. | — |

Reservations placed by an order are released only by cancelling the order. Releasing them when INBUCO confirms the order is planned for phase 2 (webhooks).

---

## 5. Business Rules

1. **ERP owns stock** — `Inventory.erpAvailable` is written only by the synchronisation. Application code only writes `reservedQuantity`; a changed ERP quantity never restores or removes a reservation.
2. **Product validation** — reserving requires an `ACTIVE`, non-deleted product (`400` otherwise). Releasing is always allowed.
3. **No overselling** — a reservation larger than the sellable quantity returns `409 CONFLICT` with `{ available, requested }`.
4. **Atomicity** — the reservation update and its `InventoryMovement` insert run in one Prisma transaction (or the caller's transaction, e.g. order creation); if either fails nothing is persisted.
5. **Concurrency safety** — the update is conditional on the reserved quantity read inside the transaction. A concurrent change fails the request with `409` instead of overwriting it.
6. **Lazy records** — a product without an `Inventory` row gets one (zero stock) the first time a release is applied. A reservation on such a product fails with `409` (nothing is sellable).
7. **Branch stock** — `InventoryService.getBranchStock(productId)` returns `[{ branchId, name, erpAvailable }]` from `ProductBranchStock`. `InventoryService.assertBranchCanFulfil(branchId, lines)` is used by the orders module when a pickup branch is assigned or confirmed: for every product that has branch stock rows, the branch must have at least the requested quantity (`409` otherwise). Products without branch rows are not checked.

---

## 6. Security

- All routes require a valid Bearer token (`401` otherwise); suspended or deleted users are rejected by the `authenticate` middleware.
- Movement history requires `requireRole('ADMIN', 'SUPER_ADMIN')` plus the `INVENTORY_VIEW` permission; `CUSTOMER` receives `403`.
- Responses contain only the documented fields.
