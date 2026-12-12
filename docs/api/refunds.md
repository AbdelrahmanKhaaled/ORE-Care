# Refunds API

Base: `/api/v1/orders`. Policy: `ORE_Care_Policies_KSA.docx` 1.6 (refund after receiving and inspecting the product, same payment method; COD via bank transfer IBAN / e-wallet), 3.7, 5.1.

## When a refund exists
A refund is **never** created by a return request or approval. An administrator creates it for a `RETURNED` return with resolution `REFUND` and a `PAID` payment (`POST /admin/return-requests/:id/refund`, body `{ amount, note? }`): the return moves `RETURNED → REFUND_PENDING` and the `Refund` row is inserted in one transaction. One refund per order and per return (unique constraints, `409 REFUND_ALREADY_EXISTS`). Cancellation never creates a refund (it reports `refundRequired`).

**REFUND AMOUNT RULE — BUSINESS DECISION REQUIRED.** 1.6 says "product value and associated VAT" but says nothing about shipping fee, discounts, coupons, loyalty redemption or COD fee. The amount is therefore entered by the administrator and only validated: `0 < amount ≤ paid amount`, max 2 decimals.

## Status machine
`AWAITING_PAYOUT_DETAILS` (COD) / `PENDING` → `PROCESSING` → `SUCCEEDED` | `FAILED` | `UNKNOWN`.
`FAILED → PENDING` via retry. `UNKNOWN` is never retried; it is reconciled by recording `SUCCEEDED` or `FAILED` after verification. Errors are `409 REFUND_INVALID_STATE`.
On `SUCCEEDED` (one transaction): refund `SUCCEEDED`, `payoutDestination` cleared, return `REFUND_PENDING → REFUNDED` (+history), payment `PAID → REFUNDED`, customer notified once (AR/EN).

## Customer
`PUT /:id/refund/payout` `{ payoutMethod: IBAN|EWALLET, destination: 6-64 chars }` – own refund, only while `AWAITING_PAYOUT_DETAILS` or `PENDING`; sets status `PENDING`. Response shows the mask (`•••• 7519`) only. No IBAN-format validation is applied (format/channel undecided).

## Admin (`ORDERS_VIEW` / `ORDERS_UPDATE_STATUS`, audited)
`GET /admin/refunds?status&page&limit`, `GET /admin/refunds/:id`, `POST /admin/refunds/:id/process` (claims one attempt; `409` if not `PENDING`; COD requires payout details), `POST /admin/refunds/:id/result` `{ outcome, payoutReference?, error? }` (`SUCCEEDED` requires `payoutReference`), `POST /admin/refunds/:id/retry`.
Admin responses include `gatewayIdempotencyKey = refund-<id>` — stable across retries for a future gateway. No payment gateway is implemented.

## Security
The full payout destination is never returned by any endpoint, never audited or logged, and cleared on success. **It is stored in plaintext in `payout_destination` — BUSINESS/SECURITY DECISION REQUIRED**: options are application-level envelope encryption with a KMS/secret-manager key, or database column encryption; no key management was invented.
