# ORÈ CARE — Wishlist Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/wishlist` (also mounted under `/api/v1/wishlist`)  
**Security:** Bearer JWT Access Token (`authenticate` middleware required on all endpoints)  

---

## 1. Overview

The **Wishlist Module** lets authenticated users save products for later.

Not supported by design: guest wishlists, sharing, notifications.

### Data model

The schema has **no separate `Wishlist` table**. A user's wishlist is the set of `WishlistItem` rows for that user:

```prisma
model WishlistItem {
  userId    String
  productId String
  createdAt DateTime @default(now())
  @@id([userId, productId])
}
```

As a result:

- No wishlist record needs to be created. A user without rows simply has an empty wishlist, which exists implicitly as soon as the first product is added.
- The composite primary key `(userId, productId)` guarantees at the database level that a product appears at most once per user.

Models used: `WishlistItem`, `Product`, `ProductImage`, `Brand`, plus `Inventory` (read-only) to compute availability. Prices come from the product's ERP price fields (`resolveProductPricing`).

---

## 2. Endpoints Summary

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/wishlist` | Get current user's wishlist |
| `POST` | `/api/wishlist/items` | Add a product |
| `DELETE` | `/api/wishlist/items/:productId` | Remove a product |

Add and remove return the updated wishlist.

---

## 3. Wishlist Response Shape

```json
{
  "success": true,
  "message": "Wishlist retrieved successfully",
  "data": {
    "items": [
      {
        "productId": "01923e30-0000-7000-8000-00000000p001",
        "name": "Vitamin C Serum",
        "slug": "vitamin-c-serum",
        "brand": {
          "id": "01923e20-0000-7000-8000-00000000b001",
          "name": "The Ordinary",
          "slug": "the-ordinary"
        },
        "primaryImage": "https://cdn.orecare.com/products/vitamin-c-serum.jpg",
        "sku": "VITC-30",
        "sizeValue": 30,
        "sizeUnit": "ML",
        "price": 320.75,
        "regularPrice": 400,
        "salePrice": 320.75,
        "compareAtPrice": 400,
        "onSale": true,
        "currency": "SAR",
        "stockStatus": "IN_STOCK",
        "inStock": true,
        "availableQuantity": 12,
        "availability": "IN_STOCK",
        "addedAt": "2026-09-28T13:40:00.000Z"
      }
    ],
    "totalItems": 1
  }
}
```

| Field | Description |
|---|---|
| `primaryImage` | Primary product image (falls back to first by sort order), or `null` |
| `brand` | `{ id, name, slug }`, or `null` when INBUCO sent no brand |
| `sku` | Product SKU, or `null` |
| `price` | Current unit price: the sale price when INBUCO provides a lower one, otherwise the regular price |
| `regularPrice`, `salePrice`, `compareAtPrice`, `onSale`, `currency` | ERP price fields; `salePrice` is `null` unless `onSale` |
| `stockStatus` | `IN_STOCK`, `LOW_STOCK` (sellable ≤ the product's low-stock threshold) or `OUT_OF_STOCK` |
| `availableQuantity` | Sellable stock (ERP stock minus local reservations) capped at 99; `0` for inactive products |
| `inStock` | `true` when the product is `ACTIVE` and something is sellable |
| `availability` | `IN_STOCK`: product is `ACTIVE` and something is sellable. `OUT_OF_STOCK`: `ACTIVE` but nothing sellable. `UNAVAILABLE`: product is no longer `ACTIVE`. |

The former `minPrice`, `hasMultipleVariants` and `variants[]` fields were removed (products have no variants).
| `addedAt` | When the product was added |

Items are ordered newest first. Products that were soft-deleted after being added are hidden from the list.

---

## 4. Endpoint Specifications

### 4.1 Get Wishlist (`GET /api/wishlist`)

```http
GET /api/wishlist
Authorization: Bearer <jwt-access-token>
```

Empty wishlist response:

```json
{
  "success": true,
  "message": "Wishlist retrieved successfully",
  "data": { "items": [], "totalItems": 0 }
}
```

### 4.2 Add Product (`POST /api/wishlist/items`)

```http
POST /api/wishlist/items
Authorization: Bearer <jwt-access-token>
Content-Type: application/json

{ "productId": "01923e30-0000-7000-8000-00000000p001" }
```

| Field | Rules |
|---|---|
| `productId` | Required, UUID |

Response: `201 Created` with the updated wishlist (`"message": "Product added to wishlist successfully"`).

Rules:
- The product must exist, must not be deleted, and its status must be `ACTIVE`; otherwise `404`.
- A product already in the wishlist is rejected with `409` (also when two requests race).

### 4.3 Remove Product (`DELETE /api/wishlist/items/:productId`)

```http
DELETE /api/wishlist/items/01923e30-0000-7000-8000-00000000p001
Authorization: Bearer <jwt-access-token>
```

Response: `200 OK` with the updated wishlist (`"message": "Product removed from wishlist successfully"`).

The delete is always scoped to `(req.user.id, productId)`, so only the caller's own entry can be removed.

---

## 5. Errors

| Status | Code | Message | When |
|---|---|---|---|
| `401` | `UNAUTHORIZED` | — | Missing / invalid / expired token |
| `404` | `NOT_FOUND` | `Product not found or not available` | Adding a missing, deleted, `DRAFT` or `ARCHIVED` product |
| `404` | `NOT_FOUND` | `Product is not in your wishlist` | Removing a product not in the caller's wishlist |
| `409` | `CONFLICT` | `Product is already in your wishlist` | Duplicate add |
| `422` | `VALIDATION_ERROR` | `Request validation failed` | `productId` missing or not a UUID |

Duplicate example:

```json
{
  "success": false,
  "message": "Product is already in your wishlist",
  "code": "CONFLICT"
}
```

---

## 6. Security

- All routes require `authenticate`; suspended or deleted users are rejected.
- The user is always taken from the token; clients never send a user or wishlist ID.
- Every query is filtered by `req.user.id`. Removing a product that only exists in another user's wishlist returns `404` and leaves that wishlist unchanged.
- Responses exclude `userId`, product status, inventory records.
