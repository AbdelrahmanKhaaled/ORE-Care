# ORÈ CARE — Orders Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/orders` (also mounted under `/api/v1/orders`)  
**Security:** Bearer JWT Access Token (`authenticate` on all endpoints; admin endpoints additionally require `ADMIN` or `SUPER_ADMIN`)  

---

## 1. Overview

The **Orders Module** turns a user's cart into a **Cash On Delivery** order and lets admins confirm and fulfill it.

Business decisions:

- **Payment:** Cash On Delivery only. No online payments, gateways or Stripe.
- **Fulfillment:** Home delivery (`fulfillmentType = DELIVERY`). Branch pickup is not part of this module.
- **Inventory:** INBUCO owns stock. When the order is placed the quantities are **reserved** locally (`SALE` movements raise `Inventory.reservedQuantity`; `409` if a line exceeds the sellable stock). Cancelling the order releases them (`ORDER_CANCELLED`). Confirming an order does not move stock again.
- **Delivery fee:** Priced on the server from the admin-editable shipping settings (all regions): if the products subtotal is below `freeShippingThreshold` (default 150.00 SAR) the order pays `shippingFee` (default 20.00 SAR); otherwise shipping is free. Pickup orders never pay shipping. The fee is persisted on the order and never changes afterwards. See [shipping-settings.md](shipping-settings.md).
- **Currency:** `EGP`.

Prisma models used (no schema changes): `Order`, `OrderItem`, `OrderDelivery` (address snapshot), `OrderStatusHistory`, `Payment`, `Cart`, `CartItem`, `Product`, `ProductImage`, `Brand`, `Branch`, `ProductBranchStock`, `Address`, `Area`, `City`, `Inventory`, `InventoryMovement`.

---

## 2. Order Flow

```
Customer cart
    │  POST /api/orders
    ▼
PENDING ──────────────► CANCELLED        (customer: POST /api/orders/:id/cancel; also from CONFIRMED / PREPARING)
    │  PATCH /:id/confirm  (admin; ERP submission, no further stock change)
    ▼
CONFIRMED   (stays CONFIRMED until INBUCO ERP approves the order AND an admin moves it: see "ERP approval gate")
    │  PATCH /:id/status { "status": "PREPARING" }   (409 ERP_ORDER_APPROVAL_REQUIRED until erpApproval.status = APPROVED)
    ▼
PREPARING
    │  PATCH /:id/status { "status": "OUT_FOR_DELIVERY" }
    ▼
OUT_FOR_DELIVERY
    │  PATCH /:id/status { "status": "DELIVERED" }
    ▼
DELIVERED  (COD payment → PAID)
```

---

## 3. Order Statuses

The existing Prisma enum `OrderStatus` is used as-is:

| Status | Used by this module | Meaning |
|---|---|---|
| `PENDING` | ✅ | Placed by customer, awaiting admin confirmation |
| `CONFIRMED` | ✅ | Confirmed by admin; stock stays reserved |
| `PREPARING` | ✅ | Being packed (the "processing" step) |
| `OUT_FOR_DELIVERY` | ✅ | Handed to courier (the "shipped" step) |
| `DELIVERED` | ✅ | Delivered and cash collected |
| `CANCELLED` | ✅ | Cancelled before leaving the store (customer or admin); see [order-cancellation.md](order-cancellation.md) |
| `READY_FOR_PICKUP`, `PICKED_UP` | ❌ | Reserved for branch pickup (not implemented) |

There are no `PROCESSING` / `SHIPPED` values in the schema; `PREPARING` and `OUT_FOR_DELIVERY` fill those roles.

Every transition is recorded in `OrderStatusHistory` (`fromStatus`, `toStatus`, `note`, `internalNote`, `changedBy`, `createdAt`).

### Status notes (customer-facing) and tracking history

The admin `note` of a transition (`PATCH /:id/confirm`, `PATCH /:id/status`, `PATCH /admin/orders/:id/status`, including cancellation) is
**customer-facing**: it is stored with exactly that transition, returned as `statusHistory[].note` (with `createdAt`, the transition time),
and appended to the notification of that transition in every channel (stored text, push, realtime) as `Note from ORE Care: …` /
`ملاحظة من ORE Care: …`, and sent as `data.note` (the key is absent when there is no note). Applies to every status: CONFIRMED, PREPARING,
OUT_FOR_DELIVERY, DELIVERED, READY_FOR_PICKUP, PICKED_UP, CANCELLED (an admin cancellation only; the customer's own cancellation reason is
shown in the timeline but is not echoed back as an "ORE CARE note"). Notes are per entry: a later note never replaces an earlier one. A missing,
empty or whitespace-only note stores and sends nothing extra. Repeating a transition is a `409` (no second history row, no second notification;
notifications are also de-duplicated per order and status).

System-driven text (INBUCO cancellation reason, courier delivery confirmation, customer receipt confirmation, …) is stored in `internalNote`
and is **never serialized** to any API response or notification. History rows written before this change keep their text in `note`.

### ERP approval gate (CONFIRMED → PREPARING, delivery and pickup)

* `PATCH /:id/confirm` still submits the order to INBUCO (`order.created`, unchanged). A successful submission is **not** an approval.
* INBUCO's `order.confirmed` webhook (the only approval event the integration documents) now **only records** the approval on the order's ERP
  submission (`erp_confirmed_at`, `erp_invoice`, `erp_approval_branch_id`). It never changes the order status and never notifies the customer.
* `GET /orders/:id` exposes `erpApproval: { status: "PENDING" | "APPROVED", approvedAt, invoiceNumber } | null` (null while the order is PENDING or once CANCELLED).
* `CONFIRMED → PREPARING` is refused for every caller (`/orders/:id/status`, `/admin/orders/:id/status`, any future endpoint: the check lives in
  `OrdersService.updateOrderStatus`, under the order row lock) until the approval is recorded:

```json
{ "success": false, "code": "CONFLICT", "message": "This order has not been approved by INBUCO ERP yet. It can be moved to PREPARING after the ERP approval is received.",
  "error": { "code": "CONFLICT", "details": { "reason": "ERP_ORDER_APPROVAL_REQUIRED", "code": "ERP_ORDER_APPROVAL_REQUIRED", "currentStatus": "CONFIRMED", "requestedStatus": "PREPARING" } } }
```
  The order, its history and notifications are untouched. After the approval the admin performs the transition manually; it then publishes the
  internal `order.preparing` event (optional Logestechs shipment creation) exactly as before.
* Duplicate deliveries of the webhook are idempotent (first approval time and invoice are kept); an approval that arrives while the order is still
  PENDING (before the local confirmation commits) is persisted and honoured; for a CANCELLED order it is ignored; for an order that already moved on
  it is recorded without moving anything backwards.

### Allowed admin transitions (`PATCH /:id/status`)

| From | To |
|---|---|
| `CONFIRMED` | `PREPARING` |
| `PREPARING` | `OUT_FOR_DELIVERY` |
| `OUT_FOR_DELIVERY` | `DELIVERED` |

Any other transition returns `409 CONFLICT`. `PENDING → CONFIRMED` must use `PATCH /:id/confirm`, because confirmation submits the order to INBUCO. Status values not in the enum return `422`.

---

## 4. COD Payment Flow

| Event | Payment record |
|---|---|
| Order placed | `Payment` created: `method = CASH_ON_DELIVERY`, `status = PENDING`, `amount = totalAmount` |
| Order cancelled (PENDING / CONFIRMED / PREPARING) | a still-`PENDING` payment → `CANCELLED`; a `PAID` payment is left untouched and flagged `cancellation.refundRequired` (no refund is executed here) |
| Order reaches `DELIVERED` | `status → PAID`, `paidAt = now`, `collectedBy = admin ID` |

---

## 5. Inventory Reservation Rules

1. **Order creation:** inside the order transaction, every line is reserved through the Inventory module (`InventoryService.applyStockMovement`, `type = SALE`, `performedBy = customer ID`, `note = "Order <orderNumber> placed"`). The cart check (`quantity ≤ erpAvailable − reservedQuantity`) runs first; a concurrent oversell fails the whole order with `409` and leaves the cart untouched. Nothing is persisted if any write fails.
2. **Confirmation:** moves `PENDING → CONFIRMED` and submits the order to INBUCO. Stock is **not** changed again. For pickup orders with an assigned branch, the branch must still hold enough ERP branch stock (`409` otherwise; products without branch stock rows are not checked).
3. **Cancellation (PENDING, CONFIRMED or PREPARING; customer or admin):** each line's reservation is released (`ORDER_CANCELLED` movement, floored at zero).
4. **ERP stock never restores a reservation.** The synchronisation only SETs `Inventory.erpAvailable`; reservations are released only by cancellation until INBUCO confirmation handling arrives in phase 2.
5. **Pickup branch (`PUT /api/orders/:id/pickup`, admin):** the branch must be an active INBUCO branch. When the products have `ProductBranchStock` rows, the branch must have at least the ordered quantity of every such product (`409` with `The selected branch does not have enough stock of <product>`).

---

## 6. Endpoints Summary

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/orders` | Authenticated | Create order from cart |
| `GET` | `/api/orders` | Authenticated | List own orders |
| `GET` | `/api/orders/:id` | Owner or admin | Order details |
| `POST` | `/api/orders/:id/cancel` | Owner | Cancel own order before it leaves the store (optional `Idempotency-Key`) |
| `DELETE` | `/api/orders/:id` | Owner | Same cancellation without a body (kept for existing clients) |
| `GET` | `/api/orders/admin/all` | Admin | List all orders |
| `PATCH` | `/api/orders/:id/confirm` | Admin | Confirm order (submit to INBUCO) |
| `PATCH` | `/api/orders/:id/status` | Admin | Advance fulfillment status |

---

## 7. Endpoint Specifications

### 7.1 Create Order (`POST /api/orders`)

```http
POST /api/orders
Authorization: Bearer <jwt-access-token>
Content-Type: application/json

{
  "addressId": "01923e38-5678-7def-8901-abcdef056789",
  "notes": "Please call before arriving"
}
```

| Field | Rules |
|---|---|
| `addressId` | Required UUID; must belong to the user; area and city must be active and deliverable |
| `notes` | Optional, 1–500 characters |

Validation performed on every cart item: the product exists, is `ACTIVE` and not deleted; the ERP price is greater than 0; and the quantity is within the sellable stock (`erpAvailable − reservedQuantity`).

On success (single transaction): creates `Order` (PENDING), `OrderItem` snapshots, `OrderDelivery` address snapshot, `Payment` (COD, PENDING), and a status history row, then removes the ordered lines from the cart.

**Order item snapshots** keep historical data even if the product changes later: `productName`, `brandName` (empty string when the product has no brand), `sku` (the product SKU, or the first 64 characters of its INBUCO id when it has none), `sizeLabel` (e.g. `"30 ML"`), `keyIngredient`, `imageUrl`, `unitPrice`, `originalUnitPrice`, `quantity`, `lineTotal`.

#### Response (`201 Created`)

```json
{
  "success": true,
  "message": "Order placed successfully",
  "data": {
    "id": "01923f10-0000-7000-8000-00000000o001",
    "orderNumber": "ORE-20260928-9F3A1C7B",
    "status": "PENDING",
    "fulfillmentType": "DELIVERY",
    "currency": "EGP",
    "subtotalAmount": 800.97,
    "discountAmount": 0,
    "deliveryFee": 0,
    "totalAmount": 800.97,
    "customer": { "name": "Sarah Nour", "phone": "+201011112222" },
    "notes": "Please call before arriving",
    "deliveryAddress": {
      "recipientName": "Sarah Nour",
      "recipientPhone": "01011112222",
      "cityName": "Cairo",
      "areaName": "New Cairo",
      "street": "90th Street",
      "building": "12",
      "floor": "3",
      "apartment": "302",
      "landmark": "Near the mall"
    },
    "payment": { "method": "CASH_ON_DELIVERY", "status": "PENDING", "amount": 800.97, "paidAt": null },
    "items": [
      {
        "id": "01923f10-0000-7000-8000-00000000i001",
        "productId": "01923e30-0000-7000-8000-00000000p001",
        "productName": "Hydrating Serum",
        "brandName": "ORÈ Labs",
        "sku": "ORE-SER-30ML",
        "sizeLabel": "30 ML",
        "imageUrl": "https://cdn.orecare.com/products/hydrating-serum.jpg",
        "unitPrice": 250.5,
        "quantity": 2,
        "lineTotal": 501
      }
    ],
    "statusHistory": [
      { "fromStatus": null, "toStatus": "PENDING", "note": null, "createdAt": "2026-09-28T14:00:00.000Z" },
      { "fromStatus": "PENDING", "toStatus": "CONFIRMED", "note": "Thank you! We will call you before delivery", "createdAt": "2026-09-28T14:05:00.000Z" }
    ],
    "erpApproval": { "status": "PENDING", "approvedAt": null, "invoiceNumber": null },
    "canRequestRefund": false,
    "pickup": null,
    "placedAt": "2026-09-28T14:00:00.000Z",
    "completedAt": null,
    "cancelledAt": null,
    "cancelReason": null
  }
}
```

#### Errors

| Status | Message | When |
|---|---|---|
| `400` | `Cart is empty` | No cart or no items |
| `400` | `Selected address is not available for delivery` | Area/city inactive or not deliverable |
| `404` | `Address not found` | Address missing or owned by another user |
| `409` | `Some items in your cart are unavailable` | See `details.items[]` with `reason: UNAVAILABLE \| INSUFFICIENT_STOCK` |
| `409` | `This Idempotency-Key was already used with a different request…` | `details.reason: IDEMPOTENCY_KEY_CONFLICT` |
| `422` | `Request validation failed` | Invalid body, or a malformed (or, when required, missing) `Idempotency-Key` |

```json
{
  "success": false,
  "message": "Some items in your cart are unavailable",
  "code": "CONFLICT",
  "error": {
    "code": "CONFLICT",
    "message": "Some items in your cart are unavailable",
    "details": {
      "items": [
        { "cartItemId": "…", "sku": "ORE-CLN-150ML", "reason": "INSUFFICIENT_STOCK", "available": 5, "requested": 6 }
      ]
    }
  }
}
```

#### Idempotency (`Idempotency-Key` header)

Retrying `POST /orders` after a timeout or a lost response must never place a second order. Send a client-generated key:

```http
POST /api/v1/orders
Authorization: Bearer <jwt-access-token>
Idempotency-Key: 4f0d6a1e-3b7c-4c53-9a53-2d8f6d1f9a10
Content-Type: application/json
```

| Rule | Behaviour |
|---|---|
| Format | One UUID (any version, any letter case; stored lower-case). Anything else, an empty value or a repeated header: `422` with `details[0] = { location: "headers", path: "Idempotency-Key" }`. |
| Required? | **Optional** by default (existing clients keep working). `ORDER_IDEMPOTENCY_REQUIRED=true` makes a missing key `422`; enable it once every client sends one. |
| Scope | Server-defined (`orders.create`) and bound to the signed-in customer: the same key used by two customers never collides. Clients cannot choose a scope, user or resource. |
| First request | Creates the order normally. The key is committed in the same database transaction as the order. Response header `Idempotency-Replayed: false`. |
| Same key + same payload | Returns the order created by the first request (`201`, header `Idempotency-Replayed: true`) and does nothing else: no new order, stock reservation, coupon or loyalty redemption, notification or other side effect. The order is returned as it is now (its status may have advanced). |
| Same key + different payload | `409` with `error.details.reason = "IDEMPOTENCY_KEY_CONFLICT"`; nothing is executed and nothing of the first request is returned. |
| Concurrent requests, same key | Exactly one creates the order; the others return it (`Idempotency-Replayed: true`). |
| Failed attempt | Validation errors, business-rule errors (empty cart, stock, ...) and database failures leave no record: retry with the **same** key. |

The compared payload is `fulfillmentType` (default `DELIVERY`), `addressId`, `notes`, `loyaltyPoints` (default `0`) and `couponCode` (omitted and `null` differ). The cart is server state and is not part of the comparison: a replay after the order committed returns that order even though the cart is now empty. Keys are kept permanently (no expiry yet).

### 7.2 List Own Orders (`GET /api/orders?page=1&limit=20`)

```json
{
  "success": true,
  "message": "Orders retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923f10-0000-7000-8000-00000000o001",
        "orderNumber": "ORE-20260928-9F3A1C7B",
        "status": "PENDING",
        "totalAmount": 800.97,
        "currency": "EGP",
        "itemCount": 2,
        "paymentStatus": "PENDING",
        "placedAt": "2026-09-28T14:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

Newest first. `limit` is 1–100 (default 20).

### 7.3 Order Details (`GET /api/orders/:id`)

Returns the full order shape from 7.1. Customers get `404` for orders they don't own. Admins can view any order.

### 7.4 Cancel Order (`POST /api/orders/:id/cancel`, alias `DELETE /api/orders/:id`)

Owner only (another customer's order is `404`). Allowed while the order is `PENDING`, `CONFIRMED` or `PREPARING`
(policy 5.1: before it leaves the store). Body (all optional, unknown fields such as `userId` or `status` → `422`):
`{ "reasonCode": "CUSTOMER_REQUEST", "reason": "<=255 chars" }`. Optional `Idempotency-Key: <UUID>` header: a retry returns the
cancelled order with `Idempotency-Replayed: true` and changes nothing. The order gets `status = CANCELLED`, `cancelledAt`,
`cancelReason`, `cancelReasonCode`, a `cancellation` object (`reasonCode`, `reason`, `cancelledAt`, `refundRequired`) and a
status-history entry; stock, loyalty points and coupon use are given back.

| Status | When |
|---|---|
| `200` | Cancelled; returns the updated order |
| `404` | Order missing or owned by another user |
| `409` | Already cancelled (`ORDER_ALREADY_CANCELLED`), left the store (`ORDER_LEFT_THE_STORE`), completed (`ORDER_COMPLETED`), changed by a concurrent operation, or `Idempotency-Key` reused with another payload |
| `422` | Invalid body / header |

Full rules, reason codes, matrix, admin endpoint and the payment/refund boundary: [order-cancellation.md](order-cancellation.md).

### 7.5 List All Orders — Admin (`GET /api/orders/admin/all`)

Query: `page` (default 1), `limit` (1–100, default 20), `status` (optional, any `OrderStatus`). Same response shape as 7.2.

```http
GET /api/orders/admin/all?status=PENDING&page=1&limit=50
Authorization: Bearer <admin-jwt>
```

### 7.6 Confirm Order — Admin (`PATCH /api/orders/:id/confirm`)

Optional body `{ "note": "<=255 chars, customer-facing>" }`. Returns the updated order with `status: "CONFIRMED"`. The order stays `CONFIRMED` until
INBUCO approves it and an administrator moves it to `PREPARING` (see "ERP approval gate").

| Status | When |
|---|---|
| `200` | Confirmed |
| `404` | Order not found |
| `409` | Order is not `PENDING` |
| `409` | `Product for SKU <sku> no longer exists` — the product was removed after the order was placed |
| `409` | `The selected branch does not have enough stock of <product>` — pickup order whose assigned branch lacks ERP branch stock |

### 7.7 Update Status — Admin (`PATCH /api/orders/:id/status`)

```http
PATCH /api/orders/01923f10-0000-7000-8000-00000000o001/status
Authorization: Bearer <admin-jwt>
Content-Type: application/json

{ "status": "OUT_FOR_DELIVERY", "note": "Courier: Mahmoud" }
```

| Field | Rules |
|---|---|
| `status` | Required; must be the next allowed status (section 3) |
| `note` | Optional, 1–255 characters; **customer-facing**: stored in status history, shown in tracking and sent in the notification |

Side effects:
- `OUT_FOR_DELIVERY` sets `OrderDelivery.dispatchedAt`.
- `DELIVERED` sets `Order.completedAt` and `OrderDelivery.deliveredAt`, and marks the COD payment `PAID` (`paidAt`, `collectedBy`).

Invalid transition example (`409`):

```json
{
  "success": false,
  "message": "Invalid status transition from CONFIRMED to DELIVERED.",
  "code": "CONFLICT",
  "error": {
    "code": "CONFLICT",
    "message": "Invalid status transition from CONFIRMED to DELIVERED.",
    "details": { "currentStatus": "CONFIRMED", "allowedNextStatus": "PREPARING" }
  }
}
```

---

## 8. Security

- All endpoints require a valid Bearer token (`401` otherwise).
- Customers can only create, list, view and cancel **their own** orders. Foreign orders return `404` so order IDs cannot be probed.
- `GET /admin/all`, `PATCH /:id/confirm` and `PATCH /:id/status` require `ADMIN` or `SUPER_ADMIN` (`403` for customers). The role check runs before validation.
- Responses exclude `userId`, payment collector IDs and other internal fields; admin identity is stored in `OrderStatusHistory.changedBy`, `InventoryMovement.performedBy` and `Payment.collectedBy`.

---

## 9. Not Implemented (future modules)

- Online payment gateways
- Zone-, city- or weight-based shipping prices (a single all-regions rule is implemented; see [shipping-settings.md](shipping-settings.md))
- Coupons and discounts (`discountAmount` is always `0`)
- Branch pickup flow (`READY_FOR_PICKUP`, `PICKED_UP`)


## Fulfillment and provider integration update

Returns and refunds: [returns.md](returns.md), [refunds.md](refunds.md). Order detail `returnRequest` now carries `reasonCode`, `resolution`, `shippingBearer`.

See [Fulfillment, ERP and returns](fulfillment-integrations-returns.md) for pickup checkout, staff branch assignment, fulfillment filtering, receipt confirmation, return requests and explicit provider-contract blockers. Confirmation requires ERP acceptance; delivery confirmation does not require a shipping quote (the stored shipping fee is kept).
