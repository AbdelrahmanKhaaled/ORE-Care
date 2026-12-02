# ORÈ CARE — Abandoned Carts (Admin API)

Backend foundation for the dashboard's abandoned-carts view. It reuses the existing `Cart`, `CartItem`,
`User` and `Order` models; there is no new cart system, scheduler, queue or notification.

---

## 1. Definition

A cart is **abandoned** when all of these hold at the moment it is read:

1. It belongs to a user with role `CUSTOMER` whose `deletedAt` is null.
2. It has at least one `CartItem`.
3. Its **last product addition** (`carts.last_activity_at`) is **at least 1 hour ago** — exactly 1 hour counts
   (`lastActivityAt <= now − 1h`), 59 min 59 s does not.

Checkout deletes every line of the cart in the order transaction, so a cart that was turned into an order is
empty and drops out automatically, whether the order was placed before or after the hour. An empty cart is
never abandoned.

The status is **computed at read time** from `lastActivityAt`; nothing is stored, scheduled or polled.
The threshold is `ABANDONED_CART_THRESHOLD_MS` in `backend/src/modules/admin/carts/carts.service.ts`.

---

## 2. What restarts the timer

`Cart.lastActivityAt` (UTC) records the **last product addition** only. It is written in the **same Prisma
statement** as the cart line (a nested `cart.update` with `items.create` / `items.update`), so the line and the
timestamp are committed together or not at all.

| Operation | Moves `lastActivityAt`? |
|---|---|
| `POST /cart/items` — new product | Yes |
| `POST /cart/items` — more of a product already in the cart | Yes |
| `POST /orders/:id/reorder` (`CartService.addLines`) | Yes, for each line it actually adds or increases; not when nothing is added |
| `PATCH /cart/items/:id` (any quantity, including the same one or 0) | No |
| `DELETE /cart/items/:id` | No |
| `DELETE /cart/clear` | No (the cart is empty, so it can't be abandoned) |
| `POST` / `DELETE /cart/coupon` | No |
| `GET /cart` (including the first visit that creates the cart) | No (a new cart starts with `null`) |
| Any failed addition (stock, per-line limit, unavailable product, validation, database error) | No |

`CartService` and `AdminCartsService` take an optional `now: () => Date` clock (default: the system clock),
used by the tests to check the timer and the one-hour boundary without sleeping.

---

## 3. Permission

| Code | Module | Grants |
|---|---|---|
| `CARTS_VIEW` | `CARTS` (“Carts”) | Both endpoints below |

It is part of the permission catalog (`permissions.catalog.ts`) and is created by the permissions seed.
`SUPER_ADMIN` always passes; an `ADMIN` needs `CARTS_VIEW` (order or user permissions are not enough).
Customers get `403`, anonymous requests `401`. There is no customer-facing endpoint for other carts.

---

## 4. Endpoints

### `GET /api/admin/carts/abandoned`

Query: `page` (default 1), `limit` (default 20, max 100), `search` (≤ 100 chars; matches the customer's full
name, phone or email, like `GET /admin/users`). Most recently abandoned first.

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "cartId": "0190…",
        "customer": { "id": "0190…", "fullName": "Sarah Nour", "phone": "+201011112222", "email": "sarah@example.com" },
        "itemCount": 3,
        "totalUnits": 6,
        "currentSubtotal": 900.97,
        "unavailableItemCount": 1,
        "currency": "SAR",
        "lastActivityAt": "2026-10-18T10:00:00.000Z",
        "abandonedSince": "2026-10-18T11:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

- `itemCount`: cart lines; `totalUnits`: sum of quantities.
- `currentSubtotal`: every line at **today's** price at the ERP price (`resolveProductPricing`: sale price when INBUCO provides a lower one), summed in
  cents — the same subtotal the customer's cart shows. Unavailable lines are included, as in the cart.
- `unavailableItemCount`: lines that cannot be checked out as they are (product not `ACTIVE`/deleted,
  out of stock or not enough sellable stock) — the cart's `unavailableReason` rules.
- `abandonedSince` = `lastActivityAt` + 1 hour.

### `GET /api/admin/carts/abandoned/:id`

`id` is the cart ID (UUID; malformed → `422`). Returns `404 NOT_FOUND` ("Abandoned cart not found") when the
cart does not exist **or is not abandoned right now** (too recent, empty, or not a non-deleted customer's).

```json
{
  "cartId": "0190…",
  "customer": { "id": "0190…", "fullName": "Sarah Nour", "phone": "+2010…", "email": "sarah@example.com" },
  "lastActivityAt": "2026-10-18T10:00:00.000Z",
  "abandonedSince": "2026-10-18T11:00:00.000Z",
  "currency": "SAR",
  "items": [
    {
      "productId": "0190…",
      "productName": "Hydrating Serum",
      "brand": { "id": "0190…", "name": "ORÈ Labs" },
      "sku": "SER-30",
      "sizeValue": 30,
      "sizeUnit": "ML",
      "image": "https://…",
      "quantity": 2,
      "unitPrice": 250.5,
      "compareAtPrice": null,
      "lineSubtotal": 501,
      "availableQuantity": 10,
      "isAvailable": true,
      "unavailableReason": null
    }
  ],
  "totals": {
    "itemCount": 2,
    "totalUnits": 3,
    "currentSubtotal": 600.99,
    "couponDiscount": 60.09,
    "total": 540.9,
    "unavailableItemCount": 1
  },
  "coupon": { "code": "SAVE10", "status": "APPLIED", "discountAmount": 60.09, "…": "…" }
}
```

- `coupon` is the cart's attached coupon evaluated now by `CouponsService.describeForCart` (the same object
  `GET /cart` returns), or `null`. `couponDiscount` is its product discount when it still applies, else 0.
- `sku` and `brand` can be `null` (INBUCO does not always send them). `availableQuantity` is sellable stock capped at the per-line limit (99); `unavailableReason` is one of
  `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`.
- Delivery and loyalty points are priced at checkout and are not part of these totals.
- Not exposed: `userId`, `couponId`, cart line IDs, inventory records or any other user data.

---

## 5. Database

Migration `20261018150000_cart_last_activity`:

- `carts.last_activity_at DATETIME(3) NULL` (UTC, like every Prisma `DateTime`).
- Index `idx_carts_last_activity (last_activity_at)` for the threshold filter and ordering.

### Backfill limitation

Product additions were never recorded before this migration, so existing carts cannot know their real last
addition. The migration sets `last_activity_at` to the **latest `cart_items.updated_at` of the lines still in the
cart**. That time is the last addition *or a later quantity edit*, so for pre-existing carts:

- the value can be **later** than the true last addition (never earlier), so such a cart is reported abandoned
  at the earliest when it really was, possibly later — never too early;
- additions to lines that were removed afterwards are not visible;
- carts without lines stay `NULL` and get a value on their next addition.

Carts changed after the migration follow the exact rules in section 2.

---

## 6. Tests

| File | Covers |
|---|---|
| `tests/modules/cart/cart.routes.test.ts` (`lastActivityAt`) | Set on add / add-more; unchanged by quantity edits (incl. no-op), removals, clear, `GET`, failed additions; one combined write; failed write leaves line and timestamp untouched |
| `tests/modules/admin/admin-abandoned-carts.test.ts` | Reorder and coupon timer rules; 59:59 vs 1:00:00 vs later; empty, ordered, deleted-user and non-customer carts excluded; pagination, ordering, search; customer data, counts, pricing via `resolveProductPricing`, `abandonedSince`; detail items, totals, coupon, 404/422; `CARTS_VIEW` enforcement, customer/anonymous refused; injected clocks; concurrent duplicate insert |
| `tests/modules/admin/admin-access.test.ts` | Both routes in the 401/403 matrix |
