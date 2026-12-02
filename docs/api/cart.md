# ORÈ CARE — Cart Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/cart` (also mounted under `/api/v1/cart`)  
**Security:** Bearer JWT Access Token (`authenticate` middleware required on all endpoints)  

---

## 1. Overview

The **Cart Module** manages the shopping cart of authenticated users. Every user has at most one cart (`Cart.userId` is unique), created automatically on first use.

Not supported by design: guest carts, temporary carts, cart merging after login. Checkout, orders, payments, coupons, and shipping belong to other modules.

Prisma models used (no schema changes):

| Model | Usage |
|---|---|
| `Cart` | One cart per user (`id`, `userId`) |
| `CartItem` | Cart lines (`id`, `cartId`, `productId`, `quantity`); unique per `(cartId, productId)` |
| `Product` / `ProductImage` / `Brand` | SKU, size, ERP price, product name/slug, primary image, brand, availability status |
| `Inventory` | Sellable stock = `erpAvailable − reservedQuantity` (via the Inventory module) |

The cart is product-based: INBUCO products have no variants. The old `variantId` field is gone.

---

## 2. Endpoints Summary

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/cart` | Get current user's cart (auto-created if missing) |
| `POST` | `/api/cart/items` | Add a product (or increase its quantity) |
| `PATCH` | `/api/cart/items/:id` | Set item quantity (`0` removes the item) |
| `DELETE` | `/api/cart/items/:id` | Remove an item |
| `DELETE` | `/api/cart/clear` | Remove all items |

Every endpoint returns the full, recalculated cart so clients can re-render without an extra request.

---

## 3. Cart Response Shape

```json
{
  "success": true,
  "message": "Cart retrieved successfully",
  "data": {
    "id": "01923f00-0000-7000-8000-00000000c001",
    "items": [
      {
        "id": "01923f00-0000-7000-8000-00000000i001",
        "productId": "01923e30-0000-7000-8000-00000000p001",
        "sku": "ORE-SER-30ML",
        "sizeValue": 30,
        "sizeUnit": "ML",
        "product": {
          "id": "01923e30-0000-7000-8000-00000000p001",
          "name": "Hydrating Serum",
          "slug": "hydrating-serum"
        },
        "image": "https://cdn.orecare.com/products/hydrating-serum.jpg",
        "quantity": 2,
        "unitPrice": 250.5,
        "compareAtPrice": null,
        "subtotal": 501,
        "isAvailable": true
      }
    ],
    "summary": {
      "totalItems": 2,
      "totalPrice": 501
    }
  }
}
```

| Field | Description |
|---|---|
| `image` | Primary product image (falls back to the first image by sort order), or `null` |
| `productId` | The product of the line (replaces the removed `variantId`) |
| `sku` | Product SKU; `null` when INBUCO sent none |
| `brand` | `{ id, name, slug }`, or `null` when INBUCO sent no brand |
| `unitPrice` | Current ERP price: the sale price when INBUCO provides a lower one, otherwise the regular price (`resolveProductPricing`) |
| `compareAtPrice` | Struck-through price, or `null` |
| `availableQuantity` | Sellable stock (ERP stock minus local reservations) capped at 99 |
| `unavailableReason` | `null`, `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK` or `INSUFFICIENT_STOCK` (`VARIANT_UNAVAILABLE` was removed) |
| `subtotal` | `unitPrice × quantity` |
| `isAvailable` | `false` if the product was deactivated by the ERP, archived or deleted, or the sellable stock is below the cart quantity. The stock figure itself is never exposed. |
| `summary.totalItems` | Sum of all item quantities |
| `summary.totalPrice` | Sum of all subtotals (computed on every request, never stored) |

---

## 4. Endpoint Specifications

### 4.1 Get Cart (`GET /api/cart`)

```http
GET /api/cart
Authorization: Bearer <jwt-access-token>
```

Returns the cart shape above. If the user has no cart yet, an empty one is created and returned:

```json
{
  "success": true,
  "message": "Cart retrieved successfully",
  "data": { "id": "01923f00-...", "items": [], "summary": { "totalItems": 0, "totalPrice": 0 } }
}
```

### 4.2 Add Item (`POST /api/cart/items`)

```http
POST /api/cart/items
Authorization: Bearer <jwt-access-token>
Content-Type: application/json

{ "productId": "01923e30-0000-7000-8000-00000000p001", "quantity": 2 }
```

| Field | Rules |
|---|---|
| `productId` | Required, UUID |
| `quantity` | Required integer, 1–99 |

If the product is already in the cart, its quantity is increased by `quantity`. Response: `200` with the updated cart (`"message": "Item added to cart successfully"`).

### 4.3 Update Item Quantity (`PATCH /api/cart/items/:id`)

```http
PATCH /api/cart/items/01923f00-0000-7000-8000-00000000i001
Authorization: Bearer <jwt-access-token>
Content-Type: application/json

{ "quantity": 5 }
```

| Field | Rules |
|---|---|
| `quantity` | Required integer, 0–99. `0` removes the item. |

Response: `200` with the updated cart.

### 4.4 Remove Item (`DELETE /api/cart/items/:id`)

```http
DELETE /api/cart/items/01923f00-0000-7000-8000-00000000i001
Authorization: Bearer <jwt-access-token>
```

Response: `200` with the updated cart.

### 4.5 Clear Cart (`DELETE /api/cart/clear`)

```http
DELETE /api/cart/clear
Authorization: Bearer <jwt-access-token>
```

Response: `200` with the empty cart. The cart record itself is kept.

---

## 5. Errors

| Status | Code | When |
|---|---|---|
| `400` | `BAD_REQUEST` | Adding would push an item above 99 units |
| `401` | `UNAUTHORIZED` | Missing / invalid / expired token |
| `404` | `NOT_FOUND` | `Product is not available` — product missing, not `ACTIVE` (e.g. deactivated by INBUCO) or deleted |
| `404` | `NOT_FOUND` | `Cart item not found` — item does not exist **or belongs to another user** |
| `409` | `CONFLICT` | `Insufficient stock` — requested quantity exceeds the sellable stock (`erpAvailable − reservedQuantity`) |
| `422` | `VALIDATION_ERROR` | Invalid UUID, non-integer / out-of-range quantity, missing fields |

Insufficient stock example:

```json
{
  "success": false,
  "message": "Insufficient stock",
  "code": "CONFLICT",
  "details": { "available": 3, "requested": 5 }
}
```

---

## 6. Business Rules

1. **Authenticated users only** — the cart is always resolved from the token's user; clients never send a cart ID.
2. **Auto-creation** — a cart is created on first `GET`, add, or clear.
3. **Product eligibility (add & update)** — the product must exist, be `ACTIVE` and not deleted. These checks come from the Inventory module (`InventoryService.getProductInventory`), so availability rules stay in one place.
4. **Stock validation** — for add, the **resulting** line quantity (existing + added) must not exceed the sellable stock; for update, the new quantity must not. A product with no inventory record counts as 0 stock. Otherwise `409 Insufficient stock`.
5. **Merge on add** — adding a product already in the cart increases the existing line; no duplicate lines.
6. **Quantity limits** — 1–99 on add, 0–99 on update; `0` deletes the line.
7. **Stock is not reserved** — the cart validates stock at add/update time only. Stock is decremented later by the Orders module (`SALE` movement). `isAvailable` shows items whose stock dropped after they were added.
8. **Totals are computed, not stored** — `subtotal = price × quantity`, summed in integer cents to avoid floating point errors.
9. **Last product addition** — adding an item (new or more of an existing line, including reorders) sets `Cart.lastActivityAt` in the same write as the line. Quantity edits, removals, clearing and coupons leave it unchanged. It drives the admin abandoned-carts view; see [abandoned-carts.md](./abandoned-carts.md).

---

## 7. Security

- All routes require `authenticate`; suspended or deleted users are rejected.
- Ownership is checked on every item operation (`CartItem.cart.userId === req.user.id`). Items of other users return `404`, not `403`, so item IDs cannot be probed.
- Responses exclude `userId`, `cartId`, timestamps, inventory records and any user data.
