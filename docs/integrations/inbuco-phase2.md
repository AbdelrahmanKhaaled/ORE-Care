# INBUCO ERP integration — Phase 2 (ORE CARE → INBUCO `order.created`)

Scope: only the outgoing `order.created` submission on admin confirmation. **Not** in this phase: inbound INBUCO
notifications (`product.updated`, `category.updated`, `stock.updated`, `order.confirmed`, `order.cancelled` — Phase 3),
outgoing `order.cancelled`, polling / 24-hour reconciliation, cron jobs.

Contract source: `docs/integrations/inbuco.postman_collection.json` → "2. Orders -> INBUCO (webhook)" → `order.created`.

## Flow

```
PENDING order (shipping fee already fixed from the Shipping Settings at checkout and stored in orders.delivery_fee;
               delivery address incl. SPL short address stored in order_deliveries)
→ admin opens the order → "Confirm"   (no shipping quote, shipment reference or carrier destination is needed)
→ backend, in ONE locked transaction: order PENDING? · submission not PROCESSING/SUCCEEDED ·
  branch: pickup → assigned pickup branch; delivery → INBUCO delivery branch (see below) · branch exists, active, has an INBUCO id ·
  COD fee 5.00 SAR (delivery_fee is NOT changed) · payload built from the stored order and checked (items = subtotal,
  total = subtotal − discounts + shipping + COD fee) · payment state · submission claimed (PROCESSING, payload snapshot stored).
  Any failure rolls everything back; nothing is sent.
→ POST {INBUCO_BASE_URL}/ecommerce/webhooks/{INBUCO_CONNECTION_ID}   (= https://app.inbuco.net/api/v1/ecommerce/webhooks/{connectionId})
   header x-webhook-token: {INBUCO_WEBHOOK_SECRET}
→ response validated → SUCCEEDED → local status PENDING → CONFIRMED (+ history, notification)
```

Code: `backend/src/modules/integrations/inbuco.order-payload.ts` (mapping), `inbuco.client.ts` (`submitOrder`, response
handling), `order-integration.service.ts` (validation, charges, claim, outcome), `shipping-quote.service.ts` /
`shipping.routes.ts` (optional carrier quote), `delivery-branch.ts` (delivery `branch_id`). Admin: `frontend/src/features/orders/
components/order-items-card.tsx`, `fulfillment-configuration.tsx` (the former Shipment configuration step was removed).

## Payload mapping (collection field ← ORE CARE source)

| Field | Source |
|---|---|
| `event` | `"order.created"` |
| `order.id` | `orders.id` (UUID; identical on every retry) |
| `order.number` | `orders.order_number` |
| `order.status` | paid online payment → `"paid"` (documented); unpaid (COD) → `INBUCO_UNPAID_ORDER_STATUS` (undocumented → must be configured) |
| `order.currency` | `orders.currency` (SAR) |
| `order.total` | `orders.total_amount` (after shipping + COD fee; stored value, not recalculated) |
| `order.customer.name / phone` | `orders.customer_name / customer_phone` (snapshot at checkout) |
| `order.customer.email` | the ordering user's email, `null` when the account has none |
| `order.items[].product_id` | `order_items.product_id` → `products.erp_external_id` (INBUCO id; pre-INBUCO/`LEGACY-` products are refused) |
| `order.items[].sku / name / quantity / price` | order item snapshot: `sku`, `product_name`, `quantity`, `unit_price` |
| `order.shipping` | `orders.delivery_fee` = the customer shipping fee priced from the shipping settings when the order was placed (0 at/above the free-shipping threshold, for pickup, or with a FREE_DELIVERY coupon). Sent as stored: never recalculated, never taken from a Logestechs quote (customer delivery fee ≠ carrier cost) |
| `order.shipping_address` | **ORE-Care extension, not in the collection** (see below). DELIVERY: the `order_deliveries` snapshot; PICKUP: `null` |
| `order.discount` | `orders.discount_amount + loyalty_discount_amount` |
| `order.order_type` | DELIVERY → `"delivery"` (documented); PICKUP → `INBUCO_PICKUP_ORDER_TYPE` (undocumented → must be configured) |
| `order.branch_id` | pickup: assigned pickup branch; delivery: the shipping branch of an optional earlier carrier quote if one exists, otherwise the INBUCO default branch (`branches.is_default`, synced from INBUCO), otherwise the only active INBUCO branch; none → 400 `MISSING_DELIVERY_BRANCH` → `branches.erp_external_id` |
| `order.payment_method` | online → `"online"` (documented); cash on delivery → `INBUCO_COD_PAYMENT_METHOD` (undocumented → must be configured) |
| `order.payment_status` | PAID online payment → `"paid"`; cash on delivery → `"unpaid"` (agreed rule) |
| `order.created_at` | `orders.placed_at` (ISO-8601 UTC) |

The exact body of every attempt is stored in `erp_order_submissions.last_payload` (no credentials).

## `order.shipping_address` (SPL) — ORE-Care extension

The INBUCO collection has no address field in `order.created`. So that INBUCO receives the delivery location, including the
Saudi National Address **short address (SPL)**, one additive, isolated object is sent; every documented field keeps its name and value.
Naming follows the payload's snake_case convention.

```json
"shipping_address": {
  "recipient_name": "Sara Ahmed", "recipient_phone": "+966500000001",
  "city": "Riyadh", "district": "Al Olaya", "street": "King Fahd Rd", "building": "12",
  "floor": null, "apartment": null, "landmark": "Near the mall",
  "short_address": "RRRD2929"
}
```

| Field | Source (`order_deliveries`, snapshot taken when the order was placed) |
|---|---|
| `recipient_name` / `recipient_phone` | `recipient_name` / `recipient_phone` |
| `city` / `district` | `city_name` / `area_name` |
| `street` / `building` / `floor` / `apartment` / `landmark` | same columns (blank → `null`) |
| `short_address` | `short_address` (SPL, 4 letters + 4 digits, upper-case). Checkout requires it (`SHORT_ADDRESS_REQUIRED`); an older order without one sends `null` and is not blocked |

* No schema change: `order_deliveries.short_address` already existed. Later edits to the customer's address book never change it.
* `null` for pickup orders.
* Builder: `shippingAddressOf` in `inbuco.order-payload.ts`.
* **Needs INBUCO confirmation** (gap 8): that INBUCO accepts / ignores the extra member, and the field names it wants. If INBUCO
  names it differently, only `shippingAddressOf` and the `InbucoShippingAddress` type change.

## Shipment reference

`^[A-Za-z]{4}[0-9]{4}$` — exactly four ASCII letters then four digits; stored upper-case. Rejected: `ABC1234`, `ABCDE1234`, `ABCD123`,
`ABCD12345`, `1234ABCD`, `AB-1234`, `ABCD-1234`, spaces, non-ASCII letters/digits, empty. Validated in the admin form, by the
quote endpoint (422). It belongs to the optional Logestechs carrier quote only: **confirmation no longer requires it**. The collection
has no field for it, so it is stored locally (`shipments.reference`) and is **not** sent to INBUCO (contract gap #1).

## Payment and money

* `PaymentMethod` in ORE CARE has only `CASH_ON_DELIVERY`; there is no online payment flow. COD is always `payment_status: "unpaid"`;
  a COD payment that is not PENDING at confirmation is refused (409 `INVALID_PAYMENT_STATE`). The `ONLINE` branch of the mapping
  only produces `"paid"` for a payment whose status is PAID (a real confirmation) and refuses anything else; it is ready for when
  an online payment method exists.
* COD fee: fixed **5.00 SAR**, stored separately in `orders.cod_fee` (new column), applied at confirmation of **delivery** COD orders
  (the stored delivery fee is kept as is), included in `total_amount` and in the COD payment amount, shown in the admin and customer order
  summaries. It is **not** folded into `shipping`. Pickup orders get no COD fee.

## Response handling (documented: `{received:true,status:"PROCESSED"}` / `{received:true,status:"FAILED",reason}`)

| INBUCO answer | Submission state | Order |
|---|---|---|
| `received:true, status:"PROCESSED"` | SUCCEEDED (`provider_status=PROCESSED`) | → CONFIRMED |
| `received:true, status:"FAILED", reason` | FAILED, reason shown to the admin | stays PENDING, retry allowed |
| `received:false` or an `ignored` marker | FAILED | stays PENDING, retry allowed |
| HTTP 4xx | FAILED | stays PENDING, retry allowed |
| HTTP 5xx, timeout (15 s), network error, non-JSON, unrecognised body / unknown `status` | UNKNOWN (INBUCO may have it) | stays PENDING, retry allowed |

HTTP 200 alone is never treated as success. Errors never contain the webhook secret or API key; provider bodies are not echoed
except the bounded `reason`/`ignored` text.

## Retries and idempotency

* No automatic retries of the POST. A retry is a new admin **Confirm** and resends the **same** `order.id`/`order.number`.
* `SUCCEEDED` is never resent (also after a local confirmation failure: the next Confirm only finishes the local transition).
* `PROCESSING` blocks concurrent attempts (409). Shipping, pickup branch and cancellation are frozen while the submission is
  PROCESSING, UNKNOWN or SUCCEEDED, so a retry after an uncertain result sends identical amounts.

## Outgoing order.cancelled (final audit)

Documented in the same collection folder: `POST /ecommerce/webhooks/{connectionId}` with `{ "event": "order.cancelled", "order": { "id" } }`
and the same `x-webhook-token`; answer `{ received: true, status: "PROCESSED" }`.

* An admin cancelling an order INBUCO accepted (submission SUCCEEDED; order PENDING after a failed local confirmation, CONFIRMED or
  PREPARING) goes through INBUCO first: `PATCH /admin/orders/:id/status {status:"CANCELLED"}` → `order.cancelled` sent → only on
  PROCESSED the order is cancelled locally with the normal effects (payment CANCELLED, loyalty returned, coupon released, remaining
  reservation released, history).
* FAILED / 4xx → `cancel_status=FAILED`; 5xx / timeout / unreadable → `UNKNOWN`; the order is unchanged and the admin may retry
  (same order id). PROCESSING blocks a concurrent attempt. Once SUCCEEDED the cancellation is never resent: a failed local step is
  finished on retry. READY_FOR_PICKUP / OUT_FOR_DELIVERY / DELIVERED / PICKED_UP cannot be cancelled.
* Orders INBUCO never received are cancelled locally without contacting INBUCO; an UNKNOWN `order.created` still blocks cancellation.
* Customers can still only cancel PENDING orders that INBUCO has not accepted.
* Migration `20261203120000_inbuco_order_cancelled_outgoing` (additive): `cancel_status`, `cancel_accepted_at`, `cancel_last_error`.

## Stock

A successful `order.created` does **not** change local ERP stock: `inventory.erp_available`, `product_branch_stock` and
`inventory.reserved_quantity` are untouched by confirmation (regression test: *does NOT modify local ERP stock*). The local
reservation made at checkout stays until INBUCO's `order.confirmed` (released) or a cancellation; INBUCO's stock decrease arrives
with `product.updated` notifications and the daily reconciliation (Phase 3, see `inbuco-phase3.md`).

## Configuration

| Variable | Meaning |
|---|---|
| `INBUCO_BASE_URL` | `https://app.inbuco.net/api/v1` |
| `INBUCO_CONNECTION_ID` | from the INBUCO store page (path parameter) |
| `INBUCO_WEBHOOK_SECRET` | sent as `x-webhook-token` |
| `INBUCO_COD_PAYMENT_METHOD` | INBUCO's `payment_method` value for cash on delivery — **required for COD confirmations** |
| `INBUCO_UNPAID_ORDER_STATUS` | INBUCO's `order.status` value for an unpaid order — **required for COD confirmations** |
| `INBUCO_PICKUP_ORDER_TYPE` | INBUCO's `order_type` value for branch pickup — **required for pickup confirmations** |

While the last three are empty, confirmation is refused with 503 `INBUCO_CONTRACT_GAP` naming the missing setting, before anything is sent.

## Migration

`backend/prisma/migrations/20261201120000_inbuco_order_created` — additive only: `orders.cod_fee` (default 0), `shipments.reference`,
`erp_order_submissions.last_payload`, `erp_order_submissions.provider_status`. Not applied to any database.

## Contract gaps (to confirm with INBUCO)

1. No field for the 4+4 shipment reference in `order.created` (stored locally only).
2. Undocumented values: `payment_method` for COD, `order.status` for unpaid orders, `order_type` for pickup (configurable, refused until set).
3. No field for the COD fee: INBUCO receives `total` = items − discount + shipping **+ 5.00**, so its own arithmetic differs by the COD fee.
4. Deduplication of a repeated `order.id` (retry after an uncertain result) is not documented.
5. Whether `customer.email` may be null/omitted (ORE CARE accounts may have no email; null is sent).
6. Meaning of `discount` (coupon + loyalty combined is sent) and VAT expectations are not documented.
7. The `x-signature` alternative is documented; the implementation uses `x-webhook-token` (unchanged from before).
8. `order.shipping_address` (with `short_address` / SPL) is an ORE-Care extension: INBUCO must confirm it accepts the extra member and the field names.
9. Delivery `branch_id`: INBUCO must confirm that delivery orders should be booked against its default branch.

## Not tested live

No `INBUCO_CONNECTION_ID` / `INBUCO_WEBHOOK_SECRET` is configured locally and the collection points at the production host only; no
live `order.created` request was sent. All provider behaviour is covered by automated tests against a simulated transport.

## Deferred

* Phase 3: inbound notifications endpoint and handlers (`order.confirmed` should release the local reservation; `stock.updated`
  updates ERP stock; `order.cancelled` from INBUCO), outgoing `order.cancelled`.
* Future 24-hour polling / reconciliation of catalog, stock and submission states (including stuck PROCESSING/UNKNOWN submissions).
