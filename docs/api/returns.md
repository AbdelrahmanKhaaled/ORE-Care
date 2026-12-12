# Returns API

Base: `/api/v1/orders`. Policy source: `docs/legal/ORE_Care_Policies_KSA.docx` section 1 (section numbers quoted below).
Refund payout is in [refunds.md](refunds.md). Cancellation (before the order leaves the store) is in [order-cancellation.md](order-cancellation.md).

## Customer endpoints (role CUSTOMER; identity only from the token)

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/:id/returns` | Body (strict): `{ reasonCode: CHANGE_OF_MIND\|DEFECTIVE\|DAMAGED\|WRONG_ITEM, resolution?: REFUND\|REPLACEMENT (default REFUND), reason: 3-2000 chars }`. Optional `Idempotency-Key: <UUID>`; replay → `200` + `Idempotency-Replayed: true`; same key, different payload → `409 IDEMPOTENCY_KEY_CONFLICT`. `201` on creation. |
| `GET` | `/:id/returns` | Own return (status, history without actor ids, refund summary with masked payout). `404` when none or not the owner. |
| `PUT` | `/:id/refund/payout` | See refunds.md. |

Any extra field (`status`, `refundAmount`, `paymentMethod`, `userId`, `changedBy`, …) is rejected with `422`. A foreign order is `404`.

Errors: `404` not the owner; `409` order not `DELIVERED`, original shipment not `SUCCEEDED` with a persistent package identifier, or `error.details.reason = RETURN_ALREADY_REQUESTED` (one return per order, enforced by a database unique constraint).

## Administrator endpoints (ADMIN / SUPER_ADMIN; `ORDERS_VIEW` for reads, `ORDERS_UPDATE_STATUS` for changes; every change is audited)

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/admin/return-requests?status&page&limit` | `{ items, pagination }`. |
| `GET` | `/admin/return-requests/:id` | Full detail incl. history, policy flags, refund summary (masked). |
| `PATCH` | `/admin/return-requests/:id` | `{ status: APPROVED\|REJECTED, note? (required for REJECTED), policyConfirmed? }`. Approving a `CHANGE_OF_MIND` return requires `policyConfirmed: true` (`409 RETURN_POLICY_CONFIRMATION_REQUIRED`). Repeating the same decision is a no-op. |
| `POST` | `/admin/return-requests/:id/shipment` | Provider return shipment. `503` while the Logestechs delivered-return contract is undocumented. |
| `PATCH` | `/admin/return-requests/:id/status` | `{ status: RETURN_IN_PROGRESS\|RETURNED\|COMPLETED, note?, restock? }`. |
| `POST` | `/admin/return-requests/:id/refund` | `{ amount, note? }` – see refunds.md. |

## State machine

```
PENDING ──approve──▶ APPROVED ──(manual or provider shipment)──▶ RETURN_IN_PROGRESS ──received──▶ RETURNED
   └──reject──▶ REJECTED                                                                    │
RETURNED ──create refund──▶ REFUND_PENDING ──payout SUCCEEDED──▶ REFUNDED ──▶ COMPLETED   (resolution REFUND)
RETURNED ──────────────────────────────────────────────────────────────────▶ COMPLETED   (resolution REPLACEMENT)
```

Every other transition is `409` (`error.details.reason = RETURN_INVALID_TRANSITION`). Each transition is a conditional update plus exactly one append-only `ReturnStatusHistory` row in one transaction; the loser of a race gets `409`. `RETURNED` records `returnedAt` and `restockRequested` only: **stock is never changed** by this API.

## Eligibility matrix

| Check | Rule |
| --- | --- |
| Order status | `DELIVERED` only (pickup orders cannot be returned: `ReturnRequest.shipmentId` is required) |
| Shipment | original shipment `SUCCEEDED` with persistent identifier |
| One return | per order |
| Bearer of shipping (1.5, 1.3) | `CHANGE_OF_MIND` → customer; `DEFECTIVE`/`DAMAGED`/`WRONG_ITEM` → store |
| Time window | **not enforced – BUSINESS DECISION REQUIRED** (see below). Elapsed hours are stored in `policyFlags`. |

## BUSINESS DECISION REQUIRED (not decided by the code)

1. **Return window** – 1.1 says 3 days from receipt, 1.2 says the request is submitted within 2 days, 1.3 says 24 hours for defects (placeholder `[24]`), 1.7 replacement within 7 days.
2. **Skin-care exclusion** – 1.2 says personal-hygiene and skin-care products are not accepted, 1.1 grants withdrawal. The store sells skin care and no product flag exists; an administrator must confirm (`policyConfirmed`) for change of mind.
3. **Evidence/photos** (1.3) – requested by policy, no storage exists.
4. **Restock, loyalty-point and coupon reversal** on return – policy silent; nothing is reversed.
5. **Replacement** (1.7) – operation and price difference undefined; `REPLACEMENT` only moves `RETURNED → COMPLETED`.
6. **Manual `RETURN_IN_PROGRESS`** – operational stand-in while the provider return shipment is blocked (503).
7. **Pickup orders** – cannot be returned today.
