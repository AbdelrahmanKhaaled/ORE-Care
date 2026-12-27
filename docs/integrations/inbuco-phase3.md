# INBUCO ERP integration — Phase 3 (INBUCO → ORE CARE notifications, order lifecycle, 24-hour reconciliation)

> **Update (2026-12-26):** `order.confirmed` now ALSO moves a CONFIRMED order to PREPARING automatically (notification +
> shipment job in the same transaction); see `docs/order-lifecycle/ERP_INTEGRATION_CHANGES.md`. The "only RECORDED and never
> moves the order" statements below describe the previous behaviour.

Contract source: `docs/integrations/inbuco.postman_collection.json` → "3. Notifications <- INBUCO". Nothing beyond that
collection is assumed; the gaps are listed at the end. No Shipment Gateway or Payment Gateway is called in this phase.

## Endpoint

INBUCO has **one** notifications address per store, and every event is POSTed to it. ORE CARE exposes:

```
POST {PUBLIC_API_ORIGIN}/api/v1/integrations/inbuco/notifications     (also /api/integrations/inbuco/notifications)
```

Register that URL in INBUCO as the store's notifications URL, together with the key you create for it (`INBUCO_NOTIFY_KEY`).
The route is mounted **before** the JSON parser so the signature is checked on the exact raw bytes (limit 10 MB).

### Authentication (both documented credentials are required)

| Header | Check |
|---|---|
| `x-api-key` | equals `INBUCO_NOTIFY_KEY` ("the key you created for your notifications endpoint") — constant-time compare |
| `x-signature` | equals hex `HMAC-SHA256(raw body, INBUCO_WEBHOOK_SECRET)` (the collection's pre-request script) — constant-time compare |
| `x-webhook-event` | must equal the body `event` |
| body `storeId` | must equal `INBUCO_CONNECTION_ID` |

### Body (documented)

`{ "event": "...", "storeId": "<connectionId>", "sentAt": "<ISO time>", "data": [ ... ] }` — `data` is always an array.

### Responses from ORE CARE

The collection does not document what INBUCO expects back, so ORE CARE answers in INBUCO's own webhook style:

| Situation | HTTP | Body |
|---|---|---|
| Applied | 200 | `{ received: true, status: "PROCESSED", results: [...] }` |
| Identical re-delivery of an applied/ignored body | 200 | `{ received: true, status: "PROCESSED" \| "IGNORED", duplicate: true }` |
| Recorded but not applied (unknown event) | 200 | `{ received: true, status: "IGNORED", reason }` |
| Business rejection (unknown order, mismatch, invalid record, empty category list) | 200 | `{ received: true, status: "FAILED", reason, results }` |
| Same body currently being processed | 409 | `{ received: true, status: "IN_PROGRESS" }` |
| Invalid JSON / not the contract / header-event mismatch | 400 | `{ received: false, error }` |
| Bad `x-api-key` or `x-signature` | 401 | `{ received: false, error }` |
| `storeId` is not this store | 403 | `{ received: false, error }` |
| Credentials not configured | 503 | `{ received: false, error }` |
| Unexpected processing failure (rolled back) | 500 | `{ received: true, status: "FAILED", reason }` — a re-delivery is processed again |

Secrets, keys and signatures are never logged or returned.

## Idempotency and recording

INBUCO sends no event id, so a delivery is identified by the **SHA-256 of its raw body** (`erp_webhook_events.body_hash`, unique).
Every authenticated delivery is recorded with: event type, `storeId`, `sentAt`, the INBUCO ids in `data`, received/processed
times, status (`RECEIVED`, `PROCESSED`, `FAILED`, `IGNORED`), attempts, per-record result and a sanitised error.

* PROCESSED / IGNORED body delivered again → answered as a duplicate, **not** applied again.
* FAILED body delivered again → processed again (attempts + 1).
* On top of that, every handler is semantically idempotent: products/categories are upserts with a stale-`updatedAt` guard,
  and order notifications check the order state (a second confirmation or cancellation changes nothing).

Admins can read the log: `GET /admin/erp/notifications?limit=&status=` (permission `ERP_VIEW`).

## Event → action

| Event | Action |
|---|---|
| `product.updated` | Each record (same schema as the storefront product) goes through the Phase 1 product writer: upsert by INBUCO `id` (created if new), brand derived, category linked, ERP image, `price` → `erp_price`/`regular_price`, `available` → `inventory.erp_available`, `branches[]` → `product_branch_stock` (SET, never added), `active:false` → `ARCHIVED` (unpublished), `active:true` → `ACTIVE`. Older payloads (`updatedAt` before the stored one) are skipped. Local enrichment (how to use, ingredients, key ingredient, tags, skin types/concerns/goals, featured, short description) and `reserved_quantity` are never written. Nothing is deleted. Invalid records are reported (event FAILED) while valid ones are applied. |
| `category.updated` | Documented as "the WHOLE list - replace yours": every category is upserted by INBUCO `id` with `parentId` hierarchy (unknown/self/cyclic parent → root) and `active` → `is_active`; ERP categories **missing from the list are deactivated** (never deleted) and come back when listed again. An empty list is refused (it would unpublish the whole tree). |
| `stock.updated` | **Applied** (changed in the final audit): the collection's own examples show stock changing through `stock.updated` alone (`product.updated` at 10:01 with `available: 12`, then `stock.updated` at 10:02 with `available: 11`). Each record goes through the stock-endpoint writer: `price`, total and per-branch quantities are SET, `active:false` only deactivates (never reactivates), reservations/enrichment untouched. Stock rows have no `updatedAt`, so a delivery whose `sentAt` is older than the product's last stock write is skipped (`stale`). |
| `order.confirmed` | Order found by `orderId` (= the `order.id` ORE CARE sent in `order.created`), `orderNumber` must match, and the order must have been accepted through `order.created` (submission SUCCEEDED/UNKNOWN). **This is the ERP approval: it is only RECORDED and never moves the order.** `erp_confirmed_at`, the `invoice` object (`erp_invoice`) and the `branchId` (`erp_approval_branch_id`) are stored on the submission; the reservation the order still holds is released (`ERP_CONFIRMED` movements) when the order is CONFIRMED or later. The order stays `CONFIRMED` until an administrator moves it to `PREPARING`, which the backend refuses (`409 ERP_ORDER_APPROVAL_REQUIRED`) until this approval exists. No customer notification, no `order.preparing` event. A repeated approval → `ALREADY_APPLIED` (first time/invoice kept). Order still PENDING (approval before the local confirmation committed) → recorded (`RECORDED`, nothing released; the reservation is released when the local confirmation commits). CANCELLED → ignored. |
| `order.cancelled` | Same order identification. `PENDING`, `CONFIRMED` or `PREPARING` → `CANCELLED` with the local-cancellation side effects: payment CANCELLED, loyalty points returned, coupon use released, remaining reservation released (`ORDER_CANCELLED`), reason stored (`erp_cancel_reason`, order `cancel_reason` "Cancelled by INBUCO: …"). Already CANCELLED → no-op. `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `PICKED_UP` → never changed (IGNORED `ORDER_NOT_CANCELLABLE`). |

Business failures: `UNKNOWN_ORDER`, `ORDER_MISMATCH`, `ORDER_NOT_SUBMITTED`, `ORDER_NOT_CONFIRMED_LOCALLY`, `INVALID` (record
validation). Each order record is applied in its own transaction; one bad record never blocks the others.

## Stock ownership

* **INBUCO** owns the real stock and performs the deduction.
* **ORE CARE** stores INBUCO's quantities (`inventory.erp_available`, `product_branch_stock`) and, separately, local
  reservations (`inventory.reserved_quantity`). Sellable = `erp_available − reserved_quantity`.
* Checkout reserves; `order.confirmed` releases the order's reservation (INBUCO now holds the deduction);
  cancellation releases whatever is still held. The release amount is computed from the order's own movements, so it can
  never be released twice and orders placed before reservations existed release nothing.
* Nothing in ORE CARE subtracts an order quantity from `erp_available`; INBUCO's new quantity arrives with `product.updated`
  (real time) or the daily reconciliation. **Between `order.confirmed` and the next `product.updated`, sellable stock may be
  briefly higher by the confirmed quantity** (reservation released, INBUCO deduction not received yet).

## Shipment boundary (no Shipment Gateway yet)

After an **administrator** moves an order to `PREPARING` (possible only once the INBUCO approval is recorded) and the transaction commits,
`OrderEventBus.publishOrderPreparing({ type: 'order.preparing', orderId, orderNumber, fulfillmentType, source: 'ADMIN_STATUS_UPDATE',
erpInvoiceNumber, occurredAt })` is called (`backend/src/modules/orders/order-events.ts`); the optional Logestechs shipment creation subscribes to it.
Handler failures are logged and never affect the order. (Before the ERP approval gate this event was published by the webhook itself.)

## 24-hour reconciliation

`ErpSyncService.runReconciliation()` (`ErpSyncType.RECONCILIATION`), scheduled by `ReconciliationScheduler`
(`backend/src/modules/erp/reconciliation.scheduler.ts`, started in `server.ts`; the project had no job framework, so it is an
in-process timer re-armed every day; the DB single-flight lock prevents overlapping runs across instances).

Each run (requires the Phase 1 initial import / checkpoint):

1. store, branches (upsert, default branch);
2. the whole category list (upsert + hierarchy + active flags) and deactivation of ERP categories no longer listed;
3. products changed since the last successful checkpoint (`products?updatedSince=<checkpoint − 5 s>`, all pages) — the same
   writer as `product.updated` (missed changes, active/inactive, prices, ERP fields; enrichment preserved);
4. the stock endpoint (prices, total and branch stock; reservations untouched);
5. only if everything succeeded: checkpoint := `serverTime` of the first products page.

A failed run is recorded (`erp_sync_runs`, FAILED) and **keeps the previous checkpoint**, so the next run retries the same
window. Runs are idempotent (upserts, stale guard, SET quantities) and never delete products/categories or touch orders.
Products are never archived for being absent from a delta (that only happens in a manual full sync).

## Configuration

| Variable | Purpose |
|---|---|
| `INBUCO_NOTIFY_KEY` | the key created for the notifications endpoint (`x-api-key`) — **new** |
| `INBUCO_WEBHOOK_SECRET` | HMAC key of `x-signature` (same secret as Phase 2) |
| `INBUCO_CONNECTION_ID` | expected `storeId` (same as Phase 2) |
| `ERP_RECONCILIATION_ENABLED` | `true` to run the daily reconciliation (default `false`) |
| `ERP_RECONCILIATION_TIME` | local end-of-day time `HH:MM` (default `23:30`) |
| `ERP_RECONCILIATION_UTC_OFFSET` | offset of that local time (default `+03:00`) |

## Database

Migration `backend/prisma/migrations/20261202120000_inbuco_notifications` (additive, **not applied** anywhere):
`erp_webhook_events` table; `erp_order_submissions.erp_confirmed_at / erp_invoice / erp_cancelled_at / erp_cancel_reason`;
enum values `inventory_movements.type = ERP_CONFIRMED` and `erp_sync_runs.type = RECONCILIATION`.

## Contract gaps (not guessed)

1. **No event id / delivery id**: idempotency uses the body hash + state checks.
2. **Expected response and retry policy** of INBUCO are undocumented (which status codes INBUCO retries, how often).
3. **Ordering of `stock.updated`**: stock rows carry no `updatedAt`; ORE CARE orders deliveries by `sentAt` (INBUCO clock)
   against its last stock write, and the daily reconciliation corrects any residual drift.
4. **`order.confirmed` for an order whose `order.created` outcome was UNKNOWN locally** (timeout) — the order is still PENDING in
   ORE CARE; the notification is rejected (`ORDER_NOT_CONFIRMED_LOCALLY`) until the admin finishes the confirmation.
5. **`order.confirmed.branchId` vs the branch sent in `order.created.order.branch_id`**: the collection's examples use the same `b7a2…` shape for the branch list `id`, `order.created.branch_id` and the notification `branchId`, but **no text says the notification repeats the submitted branch or that it must equal it** (it could be the branch that fulfils the order). It is therefore only stored (`erp_approval_branch_id`) and never used to accept or reject a webhook. Clarification requested from INBUCO (question A1.2 in `sandbox-verification-checklist.md`); enforce only after a written confirmation.
6. **Category deletion**: only inferable from the "whole list" semantics; ORE CARE deactivates, never deletes.
7. **Invoice**: fields stored as received (`id, number, date, total, vatAmount, qrCode`); no ORE CARE invoice document is generated.

## Verification (no live INBUCO)

All behaviour is covered by automated tests with signed simulated deliveries (`tests/modules/erp/inbuco-notifications.test.ts`,
`tests/modules/orders/inbuco-order-notifications.test.ts`, `tests/modules/erp/inbuco-reconciliation.test.ts`). No request was
sent to INBUCO, no database was migrated.
