# Fulfillment, ERP and returns

Paths below are relative to the configured API prefix. Authentication uses the existing bearer-token and permission middleware. Provider keys are backend-only environment variables.

## Customer

- `POST /orders` and `POST /orders/preview`: `fulfillmentType: "DELIVERY" | "PICKUP"` (defaults to DELIVERY for existing clients). Delivery requires an owned, deliverable `addressId`; pickup does not accept an address or `branchId`. Existing notes, coupon and loyalty fields keep their existing behavior. Pickup creates no delivery record; the branch remains unassigned until staff selects it.
- `GET /orders` includes fulfillment type. Order details include pickup information, ERP attempt summary, shipment summary, return request and `canRequestReturn`. Delivery addresses remain immutable order snapshots.
- `POST /orders/:id/received`: customer-only; verifies ownership, DELIVERY fulfillment and OUT_FOR_DELIVERY status. Completes the existing delivered/payment/loyalty transition once. The customer is not stored as the cash collector.
- `POST /orders/:id/returns`: customer-only; body `{ "reason": "Reason / notes, 3–2000 characters" }`. Requires an owned DELIVERED order and a successful original shipment with a persistent external ID, barcode or invoice. A database unique constraint prevents a second request for the same order. Returns 201 with request ID, status, reason and creation time. Foreign orders return 404; ineligible/duplicate requests return 409.

## Staff

- `GET /admin/orders?fulfillmentType=DELIVERY|PICKUP`: existing pagination, status, search and date filters remain. Status counts use the same fulfillment filter. `/orders/admin/all` also accepts fulfillment type.
- `GET /orders/admin/pickup-branches`: active branches only; requires ORDERS_VIEW.
- `PUT /orders/:id/pickup`: requires ORDERS_UPDATE_STATUS; body `{ "branchId": "uuid", "estimatedReadyAt": "optional ISO datetime" }`. PENDING pickup orders only. Saves branch name/address snapshot and a collection code. Configuration is frozen while ERP processing is in progress, ambiguous or accepted. Staff changes are audited.
- Existing confirmation routes remain `/orders/:id/confirm` and `/admin/orders/:id/status` with CONFIRMED. Both call the same service and require ERP acceptance before local confirmation and inventory deduction.
- Pickup transitions: PENDING → CONFIRMED → PREPARING → READY_FOR_PICKUP → PICKED_UP. Collection records payment, timestamp and existing loyalty credit. Delivery uses the existing statuses; dispatch requires a successful persistent shipment.
- `GET /orders/admin/return-requests?page=1&limit=20`: ORDERS_VIEW; includes order, customer, immutable purchased products, notes and original shipment.
- `PATCH /orders/admin/return-requests/:id`: ORDERS_UPDATE_STATUS; `{ "status": "APPROVED" | "REJECTED", "note": "optional, max 2000 characters" }`. Reviews a pending request; repeat identical decisions are safe. Approval alone does not claim a shipment was created.
- `POST /orders/admin/return-requests/:id/shipment`: ORDERS_UPDATE_STATUS; requires approval and a verified delivered-return provider contract. Currently returns 503 because that contract is missing. A future adapter must validate provider acceptance. Persistent operation state prevents duplicate initiation; uncertain results require reconciliation.
- `PATCH /orders/admin/return-requests/:id/status`: ORDERS_UPDATE_STATUS; `{ "status": "RETURNED" | "COMPLETED" }`. Only RETURN_IN_PROGRESS → RETURNED → COMPLETED is allowed. These are return workflow states; this endpoint does not create a refund or ERP stock movement without a documented contract. Staff actions are audited.

## Outbound shipping lookups

Staff-only backend endpoints (ORDERS_VIEW):

- `GET /orders/admin/shipping/lookups/:kind`, where kind is `regions`, `cities`, `villages`, `serviceTypes`, `vehicleTypes` or `parcelTypes`.
- `GET /orders/admin/shipping/regions/:locationId/cities`.
- `GET /orders/admin/shipping/cities/:locationId/villages`.

They call the exact documented Logestechs paths and return the provider data unmodified. No lookup IDs, labels or response envelopes are fabricated. Mapping those responses into dashboard selects awaits the actual response contract.

`POST /orders/:id/shipment-cost` requires staff ORDERS_UPDATE_STATUS and a delivery order. It currently returns 503 explaining that cost request requirements and the response contract are missing. It does not accept a browser-supplied price as a shipping quote.

## ERP failure and reconciliation

ERP operation states are separate from order statuses. An order remains PENDING on ERP failure and no local SALE movement is created. Retries reuse the existing order ID; the Inbuco guide documents duplicate protection for this ID. Accepted ERP results survive local transaction rollback. A failed local confirmation after acceptance reports `ERP_ACCEPTED_LOCAL_CONFIRMATION_FAILED`; retry completes the local transaction without resending the accepted order.

Concurrent attempts are serialized with the order row and a persistent PROCESSING state. Stuck PROCESSING attempts require operator/provider reconciliation; there is no automatic expiry that could silently resend an operation. Ambiguous ERP outcomes may retry using the same documented idempotent order ID. Cancellation and configuration are frozen during ambiguous/accepted submissions.

## Current provider blockers

All new confirmation flows currently fail closed: delivery needs a verified shipping quote and Inbuco COD confirmation mapping is undocumented. The supplied Inbuco example uses `paid`; unpaid cash-on-delivery orders are never sent as paid. The existing paid-order serializer and acceptance parser are implemented but not a substitute for the missing COD/VAT/discount contract.

Inbuco product reads validate the supplied product/page schema. Category and stock methods are raw reads only: their response schemas are absent. No production catalog/stock synchronization writer, checkpoint job or scheduler is activated.

Shipment creation requires the missing response-to-package-identifier mapping and a provider idempotency/reconciliation contract. The low-level Logestechs return method uses one original identifier in the documented query string, but application initiation remains disabled because the supplied collection describes returning an out-for-delivery package, rather than a delivered customer return.

No inbound webhook endpoints were added for Inbuco or Logestechs.
