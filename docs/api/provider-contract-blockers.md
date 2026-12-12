# Provider contract blockers

Verified against the repository only: `docs/integrations/inbuco.postman_collection.json`, `docs/integrations/Logestechs API copy.postman.json`,
`docs/integrations/*.md` and the code. Nothing below is implemented from guesses; every row fails safe today.

| Provider | Missing contract | Why needed | Current safe behaviour |
|---|---|---|---|
| INBUCO | Order lookup (what happened to order X). The collection has no such request. | Settle an UNKNOWN `order.created` / `order.cancelled` automatically | `UNKNOWN` is never retried automatically. Admin checks INBUCO and records the outcome through `POST /orders/:id/integration/resolve`. |
| INBUCO | Behaviour of a repeated `order.created` with the same order id (duplicate vs idempotent vs error). | Decide whether the admin retry after UNKNOWN is safe | The retry resends the same order id only after an administrator chose it; `SUCCEEDED` is never resent (compare-and-swap claim). |
| INBUCO | Idempotency key / dedupe semantics for outbound webhooks. | Safe automatic retry of 5xx / timeouts | No automatic retry. |
| INBUCO | Cancellation lookup / status of `order.cancelled`. | Settle UNKNOWN cancellations | Same admin-driven resolution as above; `SUCCEEDED` cancel is never resent. |
| INBUCO | Reconciliation feed for orders (only catalog/stock reconciliation exists). Inbound `order.confirmed` / `order.cancelled` notifications are the only order signals. | Detect orders stuck without a confirmation | Stuck `PROCESSING`/`UNKNOWN` rows are listed (`GET /orders/admin/integration-operations`); no timeout is invented. |
| INBUCO | Values for `INBUCO_COD_PAYMENT_METHOD`, `INBUCO_UNPAID_ORDER_STATUS`, `INBUCO_PICKUP_ORDER_TYPE`. | COD / pickup `order.created` payloads | Refused with `INBUCO_CONTRACT_GAP` while empty. |
| Logestechs | Package lookup by our reference / "list packages" for an UNKNOWN create. Status needs an id, barcode or invoice we do not have after a timeout. | Prove that a timed-out create did not create a package | A blind second create is blocked (409 `SHIPMENT_NEEDS_RECONCILIATION`). Admin links the existing package (verified through `GET /packages/status`) or resolves FAILED after checking the Logestechs panel. |
| Logestechs | Create response shape and error body shapes (the collection documents no response). | Reliable identifier extraction, FAILED vs UNKNOWN classification | Answers without an identifier become `UNKNOWN`; only HTTP 4xx is `FAILED`. Creation is disabled by default (`LOGESTECHS_SHIPMENT_CREATION_ENABLED=false`) until verified on the test server. |
| Logestechs | Delivered-return (customer to store) shipment: endpoint, request, acceptance response. `PUT /packages/return` returns to the *sender* only. | Return pickup after delivery | `POST /admin/return-requests/:id/shipment` answers 503; return stays `APPROVED`, nothing is called. |
| Logestechs | Cancellation lookup / idempotency of `PUT /packages/cancel`; statuses that allow cancellation beyond the single documented one. | Settle UNKNOWN cancels, widen cancellation | Only the documented cancellable status is cancelled; UNKNOWN cancel is admin-retried or resolved. |
| Logestechs | Webhooks. None documented. | Push status updates | Manual / optional polling (`LOGESTECHS_STATUS_POLL_MINUTES`, default off). |
| Payment gateway | Everything: provider choice, refund API, refund idempotency key, refund status lookup, webhooks (signature, events), failure / UNKNOWN semantics, provider reference format, supported payment methods (mada, cards, Apple Pay, STC Pay, Tabby/Tamara), settlement timing. | Automatic refunds and online payments | No gateway is implemented. Refunds are manual: an administrator pays out and records `SUCCEEDED` (needs a payout reference), `FAILED` or `UNKNOWN`. A refund is never `SUCCEEDED` because a request was sent. `gatewayIdempotencyKey = refund-<id>` is stable for a future gateway. Online payment is not enabled; COD is the live method. |

## Payment gateway readiness (what is already in place)

| Concern | State |
|---|---|
| Payment model | `payments` with status, method, `provider`, `provider_reference`; unique `(provider, provider_reference)`. |
| Refund model | `refunds`: one per order and per return (unique), `amount > 0` CHECK, `AWAITING_PAYOUT_DETAILS -> PENDING -> PROCESSING -> SUCCEEDED / FAILED / UNKNOWN`, `provider`, `provider_reference` (unique with provider), `payout_reference`, `payout_mask`. |
| Transitions | Each is a conditional update: only one caller claims `PROCESSING`; `UNKNOWN` is never retried and is resolved only by recording `SUCCEEDED` or `FAILED` after verification. `SUCCEEDED` runs in one transaction (refund, return `REFUNDED`, payment `REFUNDED`, destination cleared, one notification). |
| Idempotency | Stable `gatewayIdempotencyKey`; duplicate refund creation is a 409. |
| Audit | Every effective refund transition writes one audit row (never the destination). |
| Missing | Webhook receiver, gateway client, provider-side reconciliation, provider status mapping, refund-to-original-method routing (needs the provider's methods), PCI scope decisions. |

Information the provider must supply before implementation: sandbox credentials, refund request/response contract, idempotency header or field, refund status endpoint, webhook events + signature scheme, error taxonomy (which failures are definitive vs uncertain), reference formats, partial-refund rules, settlement times, and a list of supported payment methods.
