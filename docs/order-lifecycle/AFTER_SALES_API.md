# After-sales API (cancellation, returns, refunds, exchanges)

Base: `/api/v1/orders` (also `/api/orders`). Customer endpoints need a CUSTOMER bearer token and only see their own orders
(foreign orders → 404). Admin endpoints need ADMIN/SUPER_ADMIN plus `ORDERS_VIEW` (read) or `ORDERS_UPDATE_STATUS` (write).
One financial workflow: every submission is a `refund_requests` row (`requestType` REFUND | EXCHANGE | CANCELLATION) and is
re-evaluated by the policy engine under the order row lock. **Submitting never moves money.**

## Customer

### `GET /orders/:id/after-sales/eligibility`
```json
{ "orderId": "…", "policyVersion": "KSA-v1.1-draft", "policyStatus": "DRAFT_PENDING_LEGAL_REVIEW", "evaluatedAt": "2026-12-26T10:00:00.000Z",
  "receipt": { "receivedAt": "2026-12-25T14:00:00.000Z", "source": "RECEIVED_AT" },
  "actions": {
    "cancel": { "status": "INELIGIBLE", "rules": ["5.1","5.2"], "message": { "en": "This order is already completed or cancelled.", "ar": "هذا الطلب مكتمل أو ملغى بالفعل." }, "reasons": ["ORDER_FINISHED"], "deadline": null, "remainingSeconds": null },
    "delayCancellation": { "status": "INELIGIBLE", "…": "…" },
    "returnForRefund": { "status": "REQUIRES_MANUAL_REVIEW", "rules": ["1.1","1.2","1.5"], "reasons": ["RETURN_WINDOW_CONFLICT_2_VS_3_DAYS","PERSONAL_CARE_EXCLUSION_TO_CONFIRM"],
      "candidateDeadlines": ["2026-12-27T14:00:00.000Z","2026-12-28T14:00:00.000Z"], "deadline": null,
      "message": { "en": "Your return request will be reviewed by our team according to the return and exchange policy.", "ar": "ستتم مراجعة طلب الإرجاع من فريقنا وفقًا لسياسة الاسترجاع والاستبدال." } },
    "defectReport": { "status": "ELIGIBLE", "rules": ["1.3","1.5"], "requiresEvidence": true, "deadline": "2026-12-26T14:00:00.000Z", "remainingSeconds": 14400, "message": { "en": "…", "ar": "…" }, "reasons": [] },
    "exchange": { "status": "ELIGIBLE", "deadline": "2027-01-01T14:00:00.000Z", "…": "…" },
    "confirmReceipt": { "status": "ELIGIBLE", "channel": "APP", "…": "…" },
    "dataCorrection": { "status": "INELIGIBLE", "…": "…" } },
  "items": [ { "orderItemId": "…", "productName": "Serum", "quantity": 2, "claimedQuantity": 0, "maxReturnableQuantity": 2, "maxExchangeableQuantity": 2,
    "unitPrice": 60, "estimatedRefundPerUnit": 54, "restrictions": ["PERSONAL_CARE_EXCLUSION_UNDETERMINED"] } ],
  "reasonCodes": [ { "code": "CHANGE_OF_MIND", "label": { "en": "Changed my mind", "ar": "غيرت رأيي" }, "requiresEvidence": false, "kind": "CHANGE_OF_MIND" },
                   { "code": "DAMAGED", "label": { "en": "Damaged on arrival", "ar": "وصل تالفًا" }, "requiresEvidence": true, "kind": "DEFECT" } ],
  "currency": "SAR", "paidAmount": 125, "estimatedRefundableAmount": 108, "refundSlaDays": 15 }
```
Status values: `ELIGIBLE`, `INELIGIBLE` (verified rule), `REQUIRES_MANUAL_REVIEW`, `MISSING_INFORMATION`, `CONFLICTING_REQUEST`.
The expiry message ("انتهت المدة المتاحة لتقديم طلب الاسترجاع…" / "The applicable return request period for this order has expired.")
is used only when an unambiguous, resolved and enforced window has elapsed.

### `POST /orders/:id/after-sales/evidence` (multipart `file`)
JPG/PNG/WebP/GIF/AVIF by file signature (never SVG), ≤ 5 MB, ≤ 10 per order, order must be received. → `201 { id, mimeType, sizeBytes, createdAt }`.
Stored privately (`PRIVATE_UPLOADS_DIR`), never under the public `/uploads`.
`GET /orders/:id/after-sales/evidence/:evidenceId` → the image (owner only; `Cache-Control: private, no-store`, `nosniff`, sandbox CSP).

### `POST /orders/:id/after-sales/requests` (optional `Idempotency-Key`)
```json
{ "type": "REFUND", "reasonCode": "DAMAGED", "reason": "The pump arrived broken",
  "items": [ { "orderItemId": "…", "quantity": 1 } ], "evidenceIds": ["…"] }
```
```json
{ "type": "EXCHANGE", "reasonCode": "CHANGE_OF_MIND", "reason": "Other shade",
  "items": [ { "orderItemId": "…", "quantity": 1, "replacementProductId": "…" } ] }
```
```json
{ "type": "CANCELLATION", "reason": "Still not delivered after a month" }
```
Strict body (amounts, statuses, flags, user ids are rejected). `orderItemId` identifies the purchased line; partial quantities
and several lines are allowed. Responses: `201` request (below); `200` + `Idempotency-Replayed: true` on replay;
`409` `POLICY_INELIGIBLE` / `POLICY_CONFLICTING_REQUEST` / `REFUND_QUANTITY_EXCEEDED` / `REFUND_EXCEEDS_PAID` / `REPLACEMENT_UNAVAILABLE`
(details carry `rules`, `reasons`, `messages: { en, ar }`); `422` validation, `POLICY_MISSING_INFORMATION` (e.g. evidence required),
`INVALID_EVIDENCE`.

```json
{ "id": "…", "orderId": "…", "requestType": "EXCHANGE", "status": "REQUESTED", "underReview": false, "reasonCode": "CHANGE_OF_MIND",
  "reason": "Other shade", "requestedAmount": 0, "approvedAmount": null, "currency": "SAR", "moneyReturned": false,
  "policyVersion": "KSA-v1.1-draft", "policyMessage": null,
  "priceDifference": { "amount": 30, "status": "PENDING_MANUAL_SETTLEMENT", "direction": "CUSTOMER_PAYS" },
  "items": [ { "orderItemId": "…", "productName": "Serum", "quantity": 1, "unitPrice": 50, "amount": 0 } ],
  "lines": [ { "orderItemId": "…", "quantity": 1, "receivedQuantity": null, "inspectionOutcome": null, "replacement": { "productId": "…", "productName": "Serum Rose", "unitPrice": 80 } } ],
  "evidence": [], "history": [ { "fromStatus": null, "toStatus": "REQUESTED", "note": null, "createdAt": "…" } ],
  "returnReceivedAt": null, "inspectedAt": null, "createdAt": "…" }
```
### `GET /orders/:id/after-sales/requests` → `{ eligibility, requests[] }` (request history).

Legacy (unchanged contract, now policy-checked): `GET/POST /orders/:id/refund-requests`, `PUT /orders/:id/refund-requests/:requestId/payout`,
`POST /orders/:id/cancel` (customer cancellation, 5.1, refused after handover with `ORDER_HANDED_TO_CARRIER`), `POST /orders/:id/returns`.

## Administrator

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /orders/admin/refund-requests?status=&requestType=&reviewRequired=true` | ORDERS_VIEW | queues (manual review, exchanges, delay cancellations) |
| `PATCH /orders/admin/refund-requests/:id` `{ status: APPROVED\|REJECTED, note?, approvedAmount? }` | ORDERS_UPDATE_STATUS | decision; reviewed cases record the decision author and note (`overrideReason`), audited |
| `POST /orders/admin/refund-requests/:id/inspection` `{ items: [{ orderItemId, receivedQuantity, inspectionOutcome }], note? }` | ORDERS_UPDATE_STATUS | once; RESELLABLE → `restockQuantity`; OPENED/DAMAGED/DEFECTIVE/NOT_RECEIVED → 0; refund capped to received value; `refundDueAt` |
| `POST /orders/admin/refund-requests/:id/exchange/complete` | ORDERS_UPDATE_STATUS | APPROVED + inspected EXCHANGE → EXCHANGED |
| `POST /orders/admin/refund-requests/:id/price-difference/settle` `{ reference }` | ORDERS_UPDATE_STATUS | manual settlement record |
| `POST /orders/admin/refund-requests/:id/process`, `/result` | ORDERS_UPDATE_STATUS | existing payout workflow (refused for exchanges / zero amounts) |
| `GET /orders/admin/refund-requests/:id/evidence/:evidenceId` | ORDERS_VIEW | private evidence (audited) |
| `GET /orders/admin/refund-requests/:id/payout-destination` | REFUNDS_REVEAL_PAYOUT | existing audited reveal |
| `GET /orders/admin/after-sales/policy`, `GET /orders/admin/after-sales/eligibility/:orderId` | ORDERS_VIEW | policy and per-order evaluation |
| `GET /admin/orders/cancellation-reasons` | ORDERS_VIEW | supported cancellation reason codes |
| `PATCH /admin/orders/:id/status` `{ status: "CANCELLED", reasonCode, note? }` | ORDERS_UPDATE_STATUS | admin cancellation (reasonCode required) |

## Inspection and payout rules

* Inspection must list **exactly** the request's lines, each once (no unknown, omitted, duplicated or extra line); received
  quantity 0..requested; `NOT_RECEIVED` ⇔ 0 units. Violations → 422 before any write.
* Under the order lock the request is re-read and claimed (APPROVED, not inspected) before lines are written; a lost claim → 409,
  nothing written. Refund = min(approved, Σ line snapshot × received / requested, remaining paid amount); nothing received →
  0.00 + `reviewRequired` (`NO_UNITS_RECEIVED`).
* A returned-goods refund (`requestType` REFUND) cannot start a payout before the inspection (409 `RETURN_NOT_INSPECTED`; also on
  retries from FAILED; guarded atomically). Delay cancellations have nothing to inspect. Legacy whole-order returns already pay only
  after `RETURNED` (`returns.service.ts`). The admin panel hides "Start payout" until the inspection is recorded.
* Exchange completion is refused when nothing was received (`NOTHING_RECEIVED`), while a price difference is pending settlement
  (`PRICE_DIFFERENCE_NOT_SETTLED`; recorded by an admin, never settled automatically), and when a partial receipt makes a recorded
  difference stale (`PARTIAL_RECEIPT_NEEDS_REVIEW`). Replacement stock is checked per replacement product, aggregated across lines.

## Financial and inventory safeguards

* Amounts are computed from the order's stored snapshots: line unit price × quantity × (subtotal − coupon − loyalty) / subtotal;
  VAT is inside the stored prices and is never added again; current catalogue prices are never used for refunds.
* Row lock per order: concurrent requests cannot over-claim units or money; cumulative approved amounts ≤ paid amount; approval can
  only lower the requested amount; inspection caps it to received units.
* Unpaid cash on delivery: no refundable money (`PAYMENT_NOT_PAID`; delay cancellation requests carry 0).
* Paid COD refunds: manual payout to an encrypted IBAN / e-wallet, masked in every response, audited reveal, never logged.
* Exchanges: replacement availability (active, priced, sellable stock) checked at request and at completion; no stock or money moved.
* Inventory: INBUCO owns stock; returned resellable units are recorded (`restock_quantity`) for the ERP, never applied locally twice.
