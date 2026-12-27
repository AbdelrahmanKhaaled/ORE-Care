# INBUCO (ERP) integration changes

## Event name

The approval webhook is **`order.confirmed`** (not "order.confirmation"), POSTed to the single notifications address
`/api/v1/integrations/inbuco/notifications`, authenticated by `x-api-key` (INBUCO_NOTIFY_KEY) **and** `x-signature`
(HMAC-SHA256 of the raw body with INBUCO_WEBHOOK_SECRET), `x-webhook-event` = body `event`, `storeId` = INBUCO_CONNECTION_ID
(all unchanged, constant-time compares). Order identification: `orderId` = the `order.id` ORE CARE sent in `order.created`,
`orderNumber` must match; the order must have been accepted (submission SUCCEEDED / UNKNOWN).

## Behaviour change: automatic PREPARING

| Before | Now |
|---|---|
| `order.confirmed` only RECORDED the approval; an administrator moved CONFIRMED → PREPARING | Recorded **and**, for a CONFIRMED order, PREPARING in the same transaction (history `source=INBUCO`, internal note with the invoice number, metadata `erpInvoiceNumber`/`erpInvoiceId`, `dedupe_key=auto-preparing:<id>`), with the outbox rows for the customer notification and (DELIVERY) the `SHIPMENT_CREATE` job. Response result `{ outcome: "APPLIED", status: "PREPARING" }` |
| Approval before the local confirmation: recorded, nothing else | Recorded + deferred `ORDER_AUTO_PREPARE` job; the confirmation itself continues to PREPARING after its commit (the job retries with backoff only if that continuation is lost) |
| — | PREPARING or later: recorded only (never regressed); CANCELLED: IGNORED; duplicate: ALREADY_APPLIED (one PREPARING row, one notification, one shipment job — verified under concurrent deliveries) |

Unchanged: authentication, body-hash duplicate detection (`erp_webhook_events`), reservation release (`ERP_CONFIRMED`
movements computed from the order's own movements, so never twice), first approval time / invoice kept, `order.cancelled`
handling, outgoing `order.created` / `order.cancelled`. The administrator's manual CONFIRMED → PREPARING (gated by the approval)
still works, e.g. if an automatic step was dead-lettered.

"Successful invoice approval": the collection documents `order.confirmed` as the approval and carries an `invoice` object; there
is no separate success flag, so the event itself is the approval. Invoice fields stored as received.

## order.created (unchanged, verified)

The payload is built from the stored order: financial values (subtotal, discount, delivery fee from the shipping settings, COD fee,
total), `shipping_address` including the SPL `short_address`, the resolved INBUCO delivery branch. No shipping quote is involved.

## Questions for INBUCO

1. Does `order.confirmed` always mean the invoice was approved (no "pending invoice" variant)? Can it be sent twice with a different invoice?
2. Which HTTP answers does INBUCO retry, how often and for how long? (ORE CARE answers 200 for business outcomes, 500 for unexpected failures.)
3. Is there an event id / delivery id we can use instead of the body hash?
4. Will `order.confirmed` ever arrive for an order whose `order.created` timed out on our side (UNKNOWN)?
5. Returns and exchanges: is there an API / document (credit note, return receipt) for restocking resellable returned goods and for exchanges?
6. Partial refunds: should ORE CARE notify INBUCO of refunds / partial returns (accounting), and with which payload?
7. Does `order.confirmed.branchId` equal the branch sent in `order.created`, or the fulfilling branch? (open since Phase 3)
