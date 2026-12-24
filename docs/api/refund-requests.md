# Post-delivery refund requests API

Base: `/api/v1/orders` (also served at `/api/orders`). A customer can ask for a **full or partial refund** of a received order
(**Delivery → `DELIVERED`, Pickup → `PICKED_UP`**). The request is tracked in its own lifecycle, **separate from the order's
fulfillment status** (the order stays `DELIVERED` / `PICKED_UP`). It is independent of whole-order [returns](returns.md) (shipping
based, delivery only) and of the cancellation refund in [refunds.md](refunds.md).

Swagger tag: **Refund requests**. Prefix every path with the API prefix; all responses use the standard envelope
`{ success, message, data }` / `{ success:false, code, error:{ code, message, details } }`.

## Lifecycle

```
REQUESTED ──approve──▶ APPROVED ──process──▶ PROCESSING ──result REFUNDED──▶ REFUNDED   (money returned, evidence stored)
    │                                   ▲          ├────result FAILED──▶ FAILED ──process (retry)──▶ PROCESSING
    └──reject──▶ REJECTED               │          └────result UNKNOWN─▶ UNKNOWN ──result REFUNDED | FAILED──▶ …
                                        └──────────────────────────────────────────────────────────────────────
```

* **`APPROVED` never means the money was returned.** Only `REFUNDED` does (`moneyReturned: true`, `processedAt` set, `payoutReference`
  stored admin-side). The approval notification says so explicitly.
* `FAILED` is retryable (`process` again, one attempt claimed at a time); `UNKNOWN` (uncertain outcome) is **never retried blindly** —
  it is resolved by recording `REFUNDED` or `FAILED` once verified.
* Every transition writes one append-only history row (`refund_request_history`) with the customer-facing note of that step, and one
  notification (once per event; payout steps once per attempt).
* Only `REJECTED` releases the claimed items and money. All other statuses keep them claimed.

## Money rules (nothing is invented)

* Requested amount = Σ `unitPrice × quantity` of the chosen items, scaled by the order's own coupon and loyalty discounts
  (`(subtotal − discount − loyaltyDiscount) / subtotal`). **Delivery and COD fees are not included**: no refund policy defines them.
* An administrator may approve a **lower** amount (`approvedAmount`); approving **more than requested is refused**
  (`409 REFUND_APPROVED_ABOVE_REQUESTED`), and so is exceeding `paid amount − every other live request` (`409 REFUND_EXCEEDS_PAID`). There is
  no way to increase a refund after the customer's server-computed claim; refunding delivery/COD fees needs a business decision and a code change.
* The sum of all live requests can never exceed the payment amount; per item, claimed units can never exceed the ordered quantity.
  Concurrent requests are serialized with a row lock on the order, so the same units can't be claimed twice.
* The order payment becomes `REFUNDED` only when the whole paid amount has been paid back; partial refunds leave it `PAID`.
* Cash on delivery is the only payment method that exists, so refunds are **paid out manually** to the customer's IBAN / e-wallet
  (collected through the payout endpoint, stored masked, cleared when refunded). There is no payment-gateway API to call; the
  "provider failure / retry" states (`FAILED`, `UNKNOWN`) describe that manual payout.

## Customer endpoints (role `CUSTOMER`; identity only from the token; a foreign order is `404`)

### `GET /orders/:id/refund-requests`

```json
{ "success": true, "data": {
  "eligibility": {
    "eligible": true, "reason": null, "currency": "SAR", "paidAmount": 125, "refundableAmount": 125,
    "items": [ { "orderItemId": "…", "productName": "Hydrating Serum", "sizeLabel": "30 ml", "imageUrl": null,
                 "unitPrice": 50, "quantity": 2, "claimedQuantity": 0, "availableQuantity": 2 } ]
  },
  "requests": [ /* RefundRequest (customer view), newest first */ ]
} }
```

`eligibility.reason` when not eligible: `REFUND_ORDER_NOT_RECEIVED`, `REFUND_PAYMENT_NOT_PAID`, `REFUND_RETURN_EXISTS`, `REFUND_NOTHING_LEFT`.
The order detail also carries `canRequestRefund: boolean`.

### `POST /orders/:id/refund-requests`

Optional header `Idempotency-Key: <UUID>` (replay → `200` + `Idempotency-Replayed: true`; same key with another body → `409 IDEMPOTENCY_KEY_CONFLICT`).

```json
{ "items": [ { "orderItemId": "01923f10-…", "quantity": 1 } ],
  "reasonCode": "DAMAGED",            // optional: CHANGE_OF_MIND | DEFECTIVE | DAMAGED | WRONG_ITEM
  "reason": "The pump arrived broken" // 3–1000 chars
}
```

The body is strict: `amount`, `status`, `userId`, … are rejected (`422`). `201` returns the customer view:

```json
{ "id": "…", "orderId": "…", "status": "REQUESTED", "isFullRefund": false, "reasonCode": "DAMAGED", "reason": "The pump arrived broken",
  "requestedAmount": 50, "approvedAmount": null, "currency": "SAR", "method": "CASH_ON_DELIVERY", "reviewNote": null,
  "moneyReturned": false, "awaitingPayoutDetails": true, "payoutMethod": null, "payoutMask": null,
  "items": [ { "orderItemId": "…", "productName": "Hydrating Serum", "sizeLabel": "30 ml", "imageUrl": null, "quantity": 1, "unitPrice": 50, "amount": 50 } ],
  "history": [ { "fromStatus": null, "toStatus": "REQUESTED", "note": null, "createdAt": "2026-12-23T10:00:00.000Z" } ],
  "createdAt": "…", "reviewedAt": null, "processedAt": null }
```

`409` reasons (`error.details.reason`): `REFUND_ORDER_NOT_RECEIVED`, `REFUND_PAYMENT_NOT_PAID`, `REFUND_RETURN_EXISTS`, `REFUND_NOTHING_LEFT`,
`REFUND_QUANTITY_EXCEEDED` (+ `availableQuantity`), `REFUND_EXCEEDS_PAID` (+ `refundableAmount`). `422` for a foreign / unknown `orderItemId`, duplicate lines or bad input.

### `PUT /orders/:id/refund-requests/:requestId/payout`

`{ "payoutMethod": "IBAN" | "EWALLET", "destination": "SA03…" }` — allowed while `REQUESTED`, `APPROVED`, `FAILED` (not once a payout started).
The destination is stored, **never echoed** (only `payoutMask`, e.g. `•••• 7519`), and cleared once `REFUNDED`. Returns the customer view.
`awaitingPayoutDetails` is true until it is provided (cash-on-delivery orders).

**Encrypted at rest.** The destination is stored AES-256-GCM encrypted (`docs/deployment/payout-encryption.md`). If the server has no `PAYOUT_ENCRYPTION_KEYS`, this endpoint answers `503` with `details.reason: PAYOUT_ENCRYPTION_NOT_CONFIGURED` and stores nothing (the app should show "try again later").

The customer view never contains reviewer/processor ids, internal errors (`lastError`) or payout references.

## Administrator endpoints (`ADMIN` / `SUPER_ADMIN`; `ORDERS_VIEW` for reads, `ORDERS_UPDATE_STATUS` for changes; every change is audited)

| Method | Path | Body | Notes |
|---|---|---|---|
| `GET` | `/admin/refund-requests?status&orderId&page&limit` | | `{ items, pagination }` (admin view) |
| `GET` | `/admin/refund-requests/:id` | | admin view |
| `PATCH` | `/admin/refund-requests/:id` | `{ status: "APPROVED"\|"REJECTED", note?, approvedAmount? }` | `note` (≤255) is **customer-facing** (notification + timeline) and required for `REJECTED`. Repeating the same decision is a `200` no-op (no second audit row / notification). |
| `POST` | `/admin/refund-requests/:id/process` | `{ note? }` | `APPROVED` or `FAILED` → `PROCESSING`; one caller claims the attempt. `409 REFUND_PAYOUT_DETAILS_MISSING` while a COD customer has not given payout details. |
| `POST` | `/admin/refund-requests/:id/result` | `{ outcome: "REFUNDED"\|"FAILED"\|"UNKNOWN", payoutReference?, confirmPayoutCompleted?, error?, note? }` | `REFUNDED` requires `payoutReference` (evidence) **and `confirmPayoutCompleted: true`** (the admin attests the transfer happened; 422 otherwise); both, the acting admin and the time are audited. `FAILED`/`UNKNOWN` require `error` (internal, never shown to the customer) and refuse `confirmPayoutCompleted`. |

Payout operators (permission `REFUNDS_REVEAL_PAYOUT`; SUPER_ADMIN passes) can decrypt the destination to make the transfer: `GET /admin/refund-requests/:id/payout-destination` -> `{ payoutMethod, destination, payoutMask }`, `Cache-Control: no-store`, only while APPROVED / PROCESSING / FAILED / UNKNOWN, audited **before** the value is returned (`REFUND_PAYOUT_DESTINATION_REVEALED`, never the value; a failed audit write refuses the request with 503). `403` without the permission, `409` when nothing can be revealed, `500 PAYOUT_DECRYPTION_FAILED` when the stored value fails its integrity check (do not pay). The same endpoint exists for return/cancellation refunds: `GET /admin/refunds/:id/payout-destination`.

Admin view = customer view + `userId`, `paymentId`, `reviewedBy`, `processedBy`, `attempts`, `lastError`, `payoutReference`, `updatedAt`, `order`
(`orderNumber`, `status`, `fulfillmentType`, `customerName`, `customerPhone`, `totalAmount`) and `changedBy` on history rows. The full payout destination is never returned or audited.

Errors: `404` unknown request; `409 REFUND_REQUEST_INVALID_STATE` (`details.from`/`to`) for any transition that is not allowed (including losing a race); `409 REFUND_EXCEEDS_PAID`.

## Notifications (type `ORDER_STATUS`, localized EN/AR, push + in-app + realtime)

`REFUND_REQUEST_RECEIVED`, `…_APPROVED`, `…_REJECTED`, `…_PROCESSING`, `…_REFUNDED`, `…_FAILED`, `…_UNKNOWN` (+ `REFUND_PAYOUT_DETAILS_NEEDED` after an approval
that still lacks payout details). The administrator's customer-facing note of the step is appended to the body (`Note from ORE Care: …` /
`ملاحظة من ORE Care: …`) and sent as `data.note`. `data`: `{ orderId, orderNumber, refundRequestId, event, refundStatus, note?, deepLink }` — note that `data.status`
is deliberately **absent** so clients that react to order statuses ignore these.

## Integrations

* **Payment provider:** none exists (cash on delivery only) → manual payout, see above.
* **INBUCO ERP:** no refund / return / restock endpoint or webhook is documented → nothing is sent to INBUCO and **stock is not changed**.
* **Returns:** a refund request is refused while a non-rejected [return](returns.md) exists (`REFUND_RETURN_EXISTS`); a return is refused while a live refund request exists (`RETURN_REFUND_REQUEST_EXISTS`).

## BUSINESS DECISIONS REQUIRED (not decided by the code)

1. **Eligibility window** – the policy sections disagree (3 days / 2 days / 24 h / 7 days, see [returns.md](returns.md)). No time limit is enforced.
2. **Delivery fee and COD fee** – refunded or not? Today excluded from the requested amount; an administrator can approve more.
3. **Skin-care / personal-hygiene exclusion (policy 1.2)** – no product flag exists; the administrator judges it when reviewing.
4. **Restock & ERP** – no INBUCO contract for returns/refunds; no stock is restored.
5. **Loyalty points / coupon** earned or used on a refunded order – nothing is reversed.
6. **Online payments** – when a gateway is added, `process`/`result` must call it with an idempotency key; `UNKNOWN` is reserved for that.

## Deployment

The change is **additive**: migration `20261223120000_erp_approval_gate_refund_requests` adds 2 nullable columns and 3 tables, touches no row. Apply with
`npx prisma migrate deploy` in a maintenance window **after** reviewing it; do not apply it to production from a developer machine. Backward compatible: existing clients ignore
the new fields (`canRequestRefund`, `erpApproval`, `pickup.branch`).
