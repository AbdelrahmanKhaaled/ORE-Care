# Mobile <-> backend integration checklist

Base URL `https://HOST/api/v1` (the legacy `/api/...` aliases still work). Every response uses the envelope
`{ success, message, data }`; errors: `{ success:false, message, code, error:{ code, message, details? } }`
(validation: HTTP **422** with an `errors[]` list). `401` = missing/expired token, `403` = wrong role or permission.
Details of each flow: `orders.md`, `order-cancellation.md`, `returns.md`, `refunds.md`, `account-deletion.md`, `legal.md`.

## 1. Headers
| Header | Where | Rule |
|---|---|---|
| `Authorization: Bearer <accessToken>` | everything except auth, health, legal | |
| `Idempotency-Key: <UUID>` | `POST /orders`, `POST /orders/:id/cancel`, `POST /orders/:id/returns` | One new UUID per user action, **reused on every retry of that action** (timeouts, lost responses). Malformed / repeated header = 422. `ORDER_IDEMPOTENCY_REQUIRED=true` will make it mandatory on `POST /orders`: ship the header before that switch. |
| `Idempotency-Replayed: true|false` | response | `true` = you got the result of an earlier identical request; show it, do not create anything locally. |

Replay status codes: orders replay returns **201** with `Idempotency-Replayed: true`; return requests replay returns **200**. Same key + different body = **409** `IDEMPOTENCY_KEY_CONFLICT` (generate a new key only when the user changed something).

## 2. Orders and cancellation
- `POST /orders` body: `{ fulfillmentType?, addressId, notes?, loyaltyPoints?, couponCode? }`. Unknown / forged fields (`userId`, `status`, `totalAmount`, `branchId` ...) are rejected (422). Prices, fees and totals are always computed by the server.
- Order statuses: `PENDING, CONFIRMED, PREPARING, READY_FOR_PICKUP, OUT_FOR_DELIVERY, DELIVERED, PICKED_UP, CANCELLED`. A delivery order stays `PENDING` until an administrator confirms it and INBUCO accepts it. Its shipping fee was fixed at checkout and does not change on confirmation.
- Customer cancel: `POST /orders/:id/cancel` body `{ reasonCode?: "CUSTOMER_REQUEST", reason?: <=255 }` (`DELETE /orders/:id` is the same). Repeating a cancel is safe. Responses: 200 cancelled / already cancelled; 409 when the order can no longer be cancelled (it left the store). A cancellation that needs INBUCO fails with an error (a provider outage is a **503**) and the order is **not** cancelled; retry later (same key).
- `refundRequired` in a cancellation response means the customer is owed money; no refund is created automatically.
- Orders of other users answer **404**.

## 3. Returns
- `POST /orders/:id/returns` `{ reasonCode: CHANGE_OF_MIND|DEFECTIVE|DAMAGED|WRONG_ITEM, resolution?: REFUND|REPLACEMENT, reason: 3-2000 }`; `GET /orders/:id/returns`.
- Only `DELIVERED` orders whose shipment has a persistent Logestechs package id (409 otherwise); one return per order (409 `RETURN_ALREADY_REQUESTED`).
- Return states: `PENDING, APPROVED, REJECTED, RETURN_IN_PROGRESS, RETURNED, REFUND_PENDING, REFUNDED, COMPLETED`. The return window is **not enforced** by the backend yet (open policy decision); do not hard-code one in the app until Business decides.
- No photo upload exists for returns.

## 4. Refund payout details (COD refunds)
- `PUT /orders/:id/refund/payout` `{ payoutMethod: "IBAN"|"EWALLET", destination: 6-64 chars }`. Allowed only while the refund is `AWAITING_PAYOUT_DETAILS` or `PENDING` (409 otherwise).
- The destination is **never returned**; only `payoutMask` (`•••• 7519`). Never log or cache the typed value; do not echo it back from the API.
- Refund view fields: `status` (`AWAITING_PAYOUT_DETAILS, PENDING, PROCESSING, SUCCEEDED, FAILED, UNKNOWN`), `amount`, `currency`, `payoutMethod`, `payoutMask`, `awaitingPayoutDetails`. Show `AWAITING_PAYOUT_DETAILS` as "add your bank/wallet details"; show `FAILED` / `UNKNOWN` as "being processed" (support follows up). `SUCCEEDED` is shown only after an administrator confirmed the payout.
- There is no online refund-to-card yet (no payment gateway).

## 5. Account deletion
- `POST /users/me/account-deletion` (or `DELETE /users/me`): **200** `{ deleted:true, deletedAt }` (sign the user out and clear local data) or **202** `{ deleted:false, status:"BLOCKED_BY_ACTIVE_ORDERS", blockingOrders:[{id,orderNumber,status}], blockingOrderCount, cancellable, ... }` (account untouched).
- `GET /users/me/account-deletion` (status, re-evaluated; 404 = never requested), `POST /users/me/account-deletion/cancel` (200; 404 nothing open; 409 `ACCOUNT_DELETION_NOT_CANCELLABLE`).
- Statuses: `PENDING, BLOCKED_BY_ACTIVE_ORDERS, APPROVED, CANCELLED, COMPLETED, REJECTED`. Administrator accounts get 403.
- After a deletion the old token returns **401**.

## 6. Changed / new for the app since the last build
| Item | Change |
|---|---|
| `Idempotency-Key` | new optional header (section 1) |
| Cancel | `reasonCode` only `CUSTOMER_REQUEST`; new 503-on-provider-failure behaviour |
| Returns + payout | new endpoints (sections 3, 4) |
| Account deletion | 202 pending state + status/cancel endpoints (section 5) |
| Legal | `GET /legal/:type?language=ar` (refund, cancellation, ...); Arabic only today; policies are a **draft** with unfilled placeholders |
| Health | `GET /health`, `GET /health/ready` (public) |

## 6b. Changes of December 2026 (all additive; old clients keep working)
- **Status notes:** `statusHistory[].note` is the customer-facing note of that very transition (+ `createdAt`); show it under its status in tracking. Notifications of every order status append `Note from ORE Care: …` (AR: `ملاحظة من ORE Care: …`) to the body and add `data.note` (key absent when there is no note). Empty notes: render nothing.
- **Pickup branch address:** `order.pickup.branchAddress` (unchanged, `''` when the branch has no address) plus `order.pickup.branch = { id, name, address, fullAddress, district, city, phone }` (every part `null` when missing). Show `fullAddress ?? address ?? branchAddress`, or a neutral "address not available"; never invent one.
- **ERP approval (staff only):** `order.erpApproval` exists but is meaningless for the app. Note that an order now stays `CONFIRMED` until staff move it to `PREPARING` (it no longer jumps automatically when INBUCO approves): do not assume a time limit between the two.
- **Post-delivery refunds** (`docs/api/refund-requests.md`): when `order.canRequestRefund` is true (DELIVERED / PICKED_UP): `GET /orders/:id/refund-requests` (eligibility with per-item `availableQuantity` + existing requests), `POST /orders/:id/refund-requests` `{ items:[{orderItemId, quantity}], reasonCode?, reason }` (optional `Idempotency-Key`; the server computes the amount), `PUT /orders/:id/refund-requests/:requestId/payout` `{ payoutMethod: IBAN|EWALLET, destination }` when `awaitingPayoutDetails`. Statuses `REQUESTED, APPROVED, REJECTED, PROCESSING, REFUNDED, FAILED, UNKNOWN`: **only `REFUNDED` / `moneyReturned: true` means the money was sent**; saving payout details can answer `503` (`details.reason: PAYOUT_ENCRYPTION_NOT_CONFIGURED`, nothing stored: show "try again later"); `APPROVED` does not. Notification `data` has `refundRequestId`, `refundStatus`, `event`, `note?` and deliberately **no** `status`, so existing order-status handlers ignore it (route by `data.refundRequestId`). 409 `details.reason`: `REFUND_ORDER_NOT_RECEIVED, REFUND_PAYMENT_NOT_PAID, REFUND_RETURN_EXISTS, REFUND_NOTHING_LEFT, REFUND_QUANTITY_EXCEEDED, REFUND_EXCEEDS_PAID`.

## 6c. Skin profile and routines (**not** additive: an app that is not updated can crash)
- **Before the backend is deployed** the app must accept `null` for `skinType`, `ageRange`, `productPreference` and `confidenceScore`, and an empty `metrics`. Show no score. Details and the order of release: [Phase 03 API contracts](../skin-intelligence/phase-03/PHASE_03_API_CONTRACTS.md#10-mobile-app).
- Skin routines are new endpoints under `/routines`: [skin-routine.md](skin-routine.md). An app that does not call them is not affected.
- **Recommendations (Phase 04):** ask `GET /features` before showing routines or personal suggestions. `GET /recommendations` can be empty more often. An app must read the notice version from the API, not keep a fixed one. Contracts and test list: [Phase 04 API contracts](../skin-intelligence/phase-04/PHASE_04_API_CONTRACTS.md#8-mobile-app).
- **Recording activity (Phase 05):** section answers and `GET /skin-profile/privacy` have a new field `activity`. Send `PRODUCT_VIEW` only when it is `ALLOWED`; hide "Not interested" when it is `AGE_RESTRICTED`. Additive: an app that ignores it keeps working, and the server refuses in any case. [Contract](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md#11-changes-to-customer-endpoints).
- **Age (Phase 06):** `GET /recommendations` is empty for customers under 18 or of unknown age, and the sections show them general lists only. Everything a mobile developer needs is in one package: [mobile integration guide](../skin-intelligence/phase-06/PHASE_06_MOBILE_INTEGRATION_GUIDE.md).

## 7. Not for mobile (staff only, never call from the app)
`/orders/admin/*`, `/orders/:id/shipment*`, `/orders/:id/shipment-cost`, `/orders/:id/integration/resolve`, `/orders/admin/integration-operations`, `/admin/*`. These answer 401/403 for customer tokens (covered by an automated authorization matrix test).

## 8. Open items affecting the app
Return window, refund timing, payout channel, replacement flow, evidence upload: see `docs/release/business-decisions-required.md`. Online payment / card refunds: `docs/api/provider-contract-blockers.md`.
