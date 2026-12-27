# Order state machine

Status enum (unchanged, `OrderStatus`): `PENDING`, `CONFIRMED`, `PREPARING`, `READY_FOR_PICKUP`, `OUT_FOR_DELIVERY`, `DELIVERED`, `PICKED_UP`, `CANCELLED`.
**No status was added.** "Completion" is a lifecycle milestone on a `DELIVERED` / `PICKED_UP` order
(`orders.finalized_at` + `completion_source`), so existing clients that parse the status enum are unaffected.

## Delivery order

```
PENDING ──admin confirm (no quote; INBUCO order.created)──► CONFIRMED
CONFIRMED ──INBUCO order.confirmed (invoice approval) [automatic]──► PREPARING      (admin manual move still possible once approved)
PREPARING ──SHIPMENT_CREATE job → Logestechs package (shipment exists, NOT a handover)
PREPARING ──carrier possession status (SCANNED_BY_DRIVER_AND_IN_CAR / SCANNED_BY_HANDLER_AND_UNLOADED) [automatic]──► OUT_FOR_DELIVERY
PREPARING ──admin "Out for delivery" (dispatch gate: no unresolved package creation)──► OUT_FOR_DELIVERY
OUT_FOR_DELIVERY / PREPARING ──DELIVERED_TO_RECIPIENT [automatic, verified carrier delivery]──► DELIVERED  (window opens)
OUT_FOR_DELIVERY ──admin "Mark delivered"──► DELIVERED  (window opens)
OUT_FOR_DELIVERY ──customer "received" (declared receipt)──► DELIVERED + completed (CUSTOMER_CONFIRMATION)
DELIVERED (window open) ──customer "received"──► completed (CUSTOMER_CONFIRMATION)
DELIVERED (window open) ──ORDER_AUTO_COMPLETE job at received_at + 24 h──► completed (AUTO_TIMEOUT)
PENDING / CONFIRMED / PREPARING (not handed over) ──customer / admin / INBUCO cancel──► CANCELLED
```

## Pickup order

```
PENDING ──admin sets branch, confirms──► CONFIRMED ──INBUCO approval [automatic]──► PREPARING
PREPARING ──admin──► READY_FOR_PICKUP ──admin "collected" (verified collection)──► PICKED_UP + completed (PICKUP_COLLECTION)
```
Pickup orders never create a Logestechs shipment and never get an automatic-completion job.

## Guards (all forward-only, compare-and-swap on the current status)

| Rule | Where |
|---|---|
| CONFIRMED → PREPARING needs `erp_confirmed_at` (row locked, read after lock) | `OrdersService.updateOrderStatus`, `autoPrepare` |
| Automatic PREPARING never regresses or reopens (PREPARING+, CANCELLED → no-op) | `autoPrepare`, `applyErpConfirmation` |
| Carrier events never deliver a cancelled / pickup order; duplicates never re-transition | `applyProviderDelivery`, `applyProviderHandover` |
| Cancellation refused after physical handover (`shipments.handed_over_at`) or once OUT_FOR_DELIVERY+ | `assertNotHandedOver`, `isCancellableStatus` |
| Completion exactly once (`finalized_at IS NULL` conditional update + history `dedupe_key`) | `completeOrder` |
| Automatic completion suspended while an after-sales request is open or a carrier exception exists | `runAutoCompletion` |

## Timestamps (UTC, `DATETIME(3)`)

| Business event | Column |
|---|---|
| Placement | `orders.placed_at` |
| Confirmation (contract, policy 6.5) | first `order_status_history` row `toStatus=CONFIRMED` |
| Invoice approval | `erp_order_submissions.erp_confirmed_at` |
| Shipment creation | `shipments.provider_created_at` |
| Physical handover | `shipments.handed_over_at` |
| Carrier delivery | `shipments.delivered_at`, `order_deliveries.delivered_at`, `orders.delivery_event_ref` |
| Actual receipt (policy anchor) | `orders.received_at` |
| Pickup collection | `order_pickups.picked_up_at` (= `orders.received_at`) |
| Customer receipt confirmation | `orders.receipt_confirmed_at` |
| Automatic completion due | `orders.auto_complete_due_at` |
| Completion | `orders.finalized_at` + `completion_source` |
| Legacy "reached DELIVERED/PICKED_UP" | `orders.completed_at` (meaning unchanged) |
| Cancellation | `orders.cancelled_at`, `cancel_reason_code` |
| After-sales request / receipt / inspection / payout | `refund_requests.created_at`, `return_received_at`, `inspected_at`, `processed_at` |
