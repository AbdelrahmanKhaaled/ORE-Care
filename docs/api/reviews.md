# ORÈ CARE — Reviews & Ratings Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Paths:** `/api/reviews` (customer) and `/api/products` (public). Both are also mounted under `/api/v1`.  

---

## 1. Overview

Customers can review products they actually received. Anyone can read a product's published reviews and its rating summary.

### Data model (existing schema only)

```prisma
model ProductReview {
  id          String
  productId   String
  userId      String
  orderItemId String?      @unique      // the delivered order line that proves the purchase
  rating      Int          @db.TinyInt
  comment     String?      @db.Text
  status      ReviewStatus @default(PUBLISHED)   // PUBLISHED | HIDDEN
  createdAt   DateTime
  updatedAt   DateTime
  @@unique([userId, productId])                    // one review per user and product
}
```

Other models used:

- `Product`: its `status` and `deletedAt` are checked, and `ratingAvg` and `ratingCount` are kept in sync.
- `Order` and `OrderItem`: used for purchase verification.
- `User`: `fullName`, shown only as a display name.

`OrderReview` (order-level reviews) is not part of this module.

---

## 2. Review Rules

1. The customer must be authenticated.
2. The product must exist, be `ACTIVE` and not be soft-deleted. Otherwise the response is `404`.
3. **Purchase verification.** The customer must have an order with status **`DELIVERED`** that contains the product. Otherwise the response is `403`.
   - Orders in `PENDING`, `CONFIRMED`, `PREPARING`, `OUT_FOR_DELIVERY` or `CANCELLED` status do not qualify, and neither do products the customer never ordered.
   - The review is linked to the most recently delivered matching order item (`orderItemId`).
4. One review per product per customer. A second attempt returns `409`, and this is also enforced by the DB unique key.
5. `rating` is an integer from 1 to 5. The column is a `TINYINT`, and 1–5 matches the summary distribution.
6. `comment` is optional, trimmed, and 3–2000 characters long. On update it can be `null` to clear it.
7. Create, update and delete each run in a transaction that also recalculates `Product.ratingAvg` (2 decimals) and `Product.ratingCount` from **published** reviews.
8. Delete is a hard delete, because the schema has no `deletedAt` column. The customer can review the product again afterwards.
9. Updating a `HIDDEN` review does not re-publish it.

`PICKED_UP` orders (pickup fulfillment) are **not** accepted. Only `DELIVERED` counts, as specified.

---

## 3. Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/reviews/products/:productId` | Customer | Create review |
| `PATCH` | `/api/reviews/:id` | Owner | Update own review |
| `DELETE` | `/api/reviews/:id` | Owner | Delete own review |
| `GET` | `/api/reviews/me` | Customer | Own reviews, including hidden ones (`page`, `limit`) |
| `GET` | `/api/products/:productId/reviews` | Public | Published reviews (`page`, `limit` ≤ 50, `sort` = `newest`\|`highest`\|`lowest`) |
| `GET` | `/api/products/:productId/rating-summary` | Public | Average, total and distribution |

---

## 4. Examples

### Create — `POST /api/reviews/products/:productId`

```json
{ "rating": 5, "comment": "My skin feels so hydrated!" }
```

`201`:

```json
{
  "success": true,
  "message": "Review created successfully",
  "data": {
    "id": "01923f50-0000-7000-8000-000000000001",
    "rating": 5,
    "comment": "My skin feels so hydrated!",
    "status": "PUBLISHED",
    "product": { "id": "0192...", "name": "Hydra Serum", "slug": "hydra-serum" },
    "createdAt": "2026-09-28T12:00:00.000Z",
    "updatedAt": "2026-09-28T12:00:00.000Z"
  }
}
```

### Update — `PATCH /api/reviews/:id`

```json
{ "rating": 4 }
```

The response is `200` with the same shape as create.

### Delete — `DELETE /api/reviews/:id`

```json
{ "success": true, "message": "Review deleted successfully", "data": null }
```

### Product reviews — `GET /api/products/:productId/reviews`

```json
{
  "success": true,
  "message": "Product reviews retrieved successfully",
  "data": {
    "items": [
      {
        "rating": 5,
        "comment": "My skin feels so hydrated!",
        "reviewerName": "Sara H.",
        "isVerifiedPurchase": true,
        "createdAt": "2026-09-28T12:00:00.000Z",
        "updatedAt": "2026-09-28T12:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
  }
}
```

- `reviewerName` is the first name plus the last-name initial (e.g. "Sara Ahmed Hassan" becomes "Sara H.").
- `isVerifiedPurchase` is `true` when the review is linked to an order item.

### Rating summary — `GET /api/products/:productId/rating-summary`

```json
{
  "success": true,
  "message": "Rating summary retrieved successfully",
  "data": {
    "average": 4.5,
    "total": 120,
    "distribution": { "5": 90, "4": 20, "3": 5, "2": 3, "1": 2 }
  }
}
```

Only `PUBLISHED` reviews are counted. A product without reviews returns `average: 0` and `total: 0`.

---

## 5. Security

- Customer endpoints require the `authenticate` middleware, and the user id always comes from the token.
- Update and delete check ownership. Another user's review returns `404`, so its existence is not disclosed.
- Public endpoints return only `PUBLISHED` reviews. They never include the email, phone, user id, review id or order item id.

---

## 6. Errors

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or invalid token on customer endpoints |
| 403 | `FORBIDDEN` | Product not in any of the customer's `DELIVERED` orders |
| 404 | `NOT_FOUND` | Product missing, inactive or deleted; review missing or not owned |
| 409 | `CONFLICT` | Product already reviewed by this customer |
| 422 | `VALIDATION_ERROR` | Invalid UUID, rating, comment, pagination or sort; empty update |
