# Order cancellation

Source: `docs/legal/ORE_Care_Policies_KSA.docx`, section 5 *Cancellation Policy* (plus 4.3 and 3.x for the related rights).

## Policy rules this implements

| § | Rule (paraphrased from the document) | Implemented as |
|---|---|---|
| 5.1 | The customer may cancel **without any fee before the order is handed to the shipping company**, through the account or customer service; the amount paid is returned in full within [7] business days | Customer `POST /orders/:id/cancel`; administrator cancellation on the customer's behalf (`CUSTOMER_REQUEST`). Refund: see "Payment and refund boundary" |
| 5.2 | After the order has left for delivery it **cannot be cancelled directly**; the return right (3 days from receipt) applies | `OUT_FOR_DELIVERY`, `DELIVERED`, `PICKED_UP` → `409` |
| 5.3 | More than 21 days' delay: the customer may cancel and gets a full refund (unless force majeure) | Reason code `LATE_DELIVERY` (administrator). Not automated, see "Not covered" |
| 5.4 | The store may cancel for: product unavailable, an obvious price/product-data error, suspected fraud, customer unreachable to confirm; any paid amount is returned in full | Administrator reason codes `PRODUCT_UNAVAILABLE`, `PRICE_OR_DATA_ERROR`, `SUSPECTED_FRAUD`, `CUSTOMER_UNREACHABLE` |
| 5.5 | Repeated refusal of COD delivery may disable COD for the account | Not a cancellation: not implemented here |

## Status matrix

"Left the store" = the order is no longer with the store (existing INBUCO rule: `READY_FOR_PICKUP` and later).

| Order status | Customer | Admin | Reason |
|---|---|---|---|
| `PENDING` | ✅ | ✅ | Before shipping (5.1) |
| `CONFIRMED` | ✅ | ✅ | Before shipping (5.1). If INBUCO accepted the order it is told first (existing outgoing `order.cancelled`) |
| `PREPARING` | ✅ | ✅ | Before shipping (5.1). Same INBUCO / Logestechs path as above |
| `READY_FOR_PICKUP` | ❌ 409 `ORDER_LEFT_THE_STORE` | ❌ | Existing rule: goods have left the store; the policy is silent for pickup (see decisions) |
| `OUT_FOR_DELIVERY` | ❌ 409 `ORDER_LEFT_THE_STORE` | ❌ | 5.2 |
| `DELIVERED`, `PICKED_UP` | ❌ 409 `ORDER_COMPLETED` | ❌ | Use the return flow |
| `CANCELLED` | ❌ 409 `ORDER_ALREADY_CANCELLED` | ❌ | Already cancelled |

Delivery and pickup orders follow the same rule (the policy does not distinguish them).

## Customer endpoint

`POST /api/v1/orders/:id/cancel` (Bearer customer token; the customer is always the token owner)

```json
{ "reasonCode": "CUSTOMER_REQUEST", "reason": "Ordered by mistake" }
```
Both optional (policy 5.1 asks for no reason; default code `CUSTOMER_REQUEST`). Unknown members (e.g. `userId`, `status`) → `422`.
Header `Idempotency-Key: <UUID>` is optional (the project's convention; not enforced for cancellation).

`200` response: the order (shape of `GET /orders/:id`) with `status: "CANCELLED"`, `canCancel: false` and
```json
"cancellation": { "reasonCode": "CUSTOMER_REQUEST", "reason": "Ordered by mistake", "cancelledAt": "…", "refundRequired": false }
```
Errors: `401`; `404` (not found or not yours); `409` (see matrix; `error.details` = `{ reason, currentStatus }`; also
"changed by another operation" and `IDEMPOTENCY_KEY_CONFLICT`); `422`.
`DELETE /api/v1/orders/:id` is the same cancellation without a body.

## Administrator endpoint

`PATCH /api/v1/admin/orders/:id/status` with `{ "status": "CANCELLED", "reasonCode": "<code>", "note"?: "<=255" }`.
Existing RBAC: role `ADMIN`/`SUPER_ADMIN` and permission `ORDERS_UPDATE_STATUS` (no new permission).
`reasonCode` is **required** for cancellation (`422` otherwise) and refused on other transitions. Codes:
`CUSTOMER_REQUEST`, `LATE_DELIVERY`, `PRODUCT_UNAVAILABLE`, `PRICE_OR_DATA_ERROR`, `SUSPECTED_FRAUD`, `CUSTOMER_UNREACHABLE`.
`note` becomes the cancel reason text. Admin cancellation is not idempotency-keyed: it is protected by the status transition (a repeat is `409`).

## What a cancellation does (one transaction)

1. Conditional status update `status = <expected> → CANCELLED` (+ `cancelledAt`, `cancelReason`, `cancelReasonCode`); losing racers get `409`.
2. A still-`PENDING` payment → `CANCELLED` (cash on delivery: nothing was collected). A `PAID` payment is untouched.
3. Loyalty points redeemed on the order are returned (existing reversal); coupon use is released; reserved stock is released (`ORDER_CANCELLED` movements).
4. Status history (`PENDING|CONFIRMED|PREPARING → CANCELLED`, `changedBy` = actor, note).
5. After commit: one localized notification (`ORDER_CANCELLED`, Arabic/English from the customer's language; one per order via its event key) and an audit entry (`ORDER_CANCELLED`, actor, old/new status, reason code, `actorType` CUSTOMER or ADMIN, `refundRequired`).

## Idempotency

`orders.cancel` scope on the existing `IdempotencyRecord` table (same mechanism as order creation). The record is the first statement of the
cancellation transaction, so it exists iff the cancellation committed. Same key + payload (`orderId`, `reasonCode`, `reason`) → the cancelled order again
(`Idempotency-Replayed: true`), no side effect repeated; same key + other payload or other order → `409 IDEMPOTENCY_KEY_CONFLICT`; concurrent retries: one executes, the rest replay.
A lost response retried **without** a key gets the natural `409 ORDER_ALREADY_CANCELLED`.

## Payment and refund boundary

Only cash on delivery exists, so an order cancelled before delivery has collected no money: `refundRequired: false`, nothing to pay back.
If a `PAID` payment ever exists, the cancellation leaves it as is and reports `refundRequired: true`; no `Refund` row is created and no gateway is called.
Executing refunds (the 7-business-day payback of 5.1/5.4) belongs to the refund phase.

## Future integration points (not implemented here)

```
Order cancelled (committed)
  → INBUCO:  outgoing order.cancelled        (already sent BEFORE the local cancel for INBUCO-accepted orders, existing flow)
  → Shipment: Logestechs package cancel      (already called before the local cancel when a live package exists, existing flow)
  → Refund:  create/execute the refund for a PAID payment (cancellation.refundRequired = true) -- refund phase
```

## Not covered / needs a business decision

* **5.3 late delivery (> 21 days) for an order already `OUT_FOR_DELIVERY`**: the policy grants the right, but exercising it needs the shipment/INBUCO side. Not automated; an administrator can only record `LATE_DELIVERY` on orders that are still cancellable.
* **`READY_FOR_PICKUP`**: the policy speaks of "handing to the shipping company"; a pickup order has none. The existing rule (goods have left the store) is kept → not cancellable.
* The "[7] business days" refund period and the force-majeure exception of 5.3 are policy placeholders/judgements; nothing computes them.
