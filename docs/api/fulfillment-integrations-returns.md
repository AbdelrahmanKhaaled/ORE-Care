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

## Logestechs shipping lookups and quotes

Staff-only (ADMIN/SUPER_ADMIN + ORDERS_VIEW). The `X-API-Key` is a backend env var and never reaches the browser. Items are normalized to `{ id, name, arabicName, regionId?, cityId? }` (provider IDs). Reference lists are cached in-process for 10 minutes; failures are not cached.

| Backend | Logestechs |
|---|---|
| `GET /orders/admin/shipping/regions?search=` | `GET /secure/integration/address/regions` (provider ignores search; filtered locally) |
| `GET /orders/admin/shipping/regions/:regionId/cities?search=` | `GET /secure/integration/address/regions/:regionId/cities` |
| `GET /orders/admin/shipping/cities/:cityId/villages?search=` | `GET /secure/integration/address/cities/:cityId/villages` |
| `GET /orders/admin/shipping/cities?search=` | `GET /secure/integration/address/cities` |
| `GET /orders/admin/shipping/villages?search&page&pageSize&cityId&regionId` → `{ items, page, pageSize, hasMore }` | `GET /secure/integration/address/villages` (its `totalRecordsNo` is 0 in practice, so `hasMore` = full page) |
| `GET /orders/admin/shipping/service-types` / `vehicle-types` / `parcel-types` | `/packages/service-type`, `/vehicle-types`, `/parcel-types` |

`POST /orders/:id/shipment-cost` (ORDERS_UPDATE_STATUS, PENDING delivery orders only), body:
`{ originBranchId, shipmentReference, originRegionId, destinationRegionId, destinationCityId, destinationVillageId, parcelTypeId?, serviceTypeId?, vehicleTypeId?, weight?, length?, width?, depth? }`.
`originBranchId` (required) is the shipping branch: an active branch with an INBUCO id, sent to INBUCO as `branch_id`. `shipmentReference` (required) is exactly 4 letters + 4 digits (e.g. `ABCD1234`; 422 otherwise), stored upper-case in `shipments.reference` and returned as `shipment.reference`. Neither is sent to Logestechs and neither is part of the quote fingerprint.
Every ID is re-validated against the provider lists and hierarchy (city ∈ region, village ∈ city), because Logestechs itself accepts mismatched combinations. The backend then calls `POST /secure/integration/packages/cost` with only `originRegionId, destinationRegionId, destinationVillageId` plus the optional fields supplied. The response `{ "cost": number }` is stored on the order's `shipments` row (`quote_status=VALID`, cost, `quoted_at`, SHA-256 fingerprint of the request, raw response, inputs and labels in `configuration`). Any failed attempt sets `quote_status=FAILED` and clears the cost, so an older quote can never back changed inputs. Concurrent calculations for one order return 409. Returns the refreshed order detail; `shipment.quote` exposes status, `usable`, expiry, error and configuration (not the raw response). Provider rejections surface as 503 with the provider's `error` text, with credentials redacted. Quotes are frozen once ERP submission starts or a shipment exists. No package is created.

The Logestechs quote is **optional** and is no longer part of order confirmation. Confirmation of a DELIVERY order needs no quote, shipment reference or carrier destination. It is sent to INBUCO against the delivery branch: the shipping branch of an optional earlier quote if one exists, otherwise the INBUCO default branch (`branches.is_default`), otherwise the only active INBUCO branch (none → 400 `MISSING_DELIVERY_BRANCH`). The branch must be active and have an INBUCO id. Inside the locked confirmation transaction, before the ERP submission, cash-on-delivery orders get the fixed 5.00 SAR `cod_fee`, and `total_amount` and the pending COD payment amount are recomputed. The customer's `delivery_fee` is NOT changed: it was priced from the shipping settings when the order was placed (see `docs/api/shipping-settings.md`). The quote cost is the carrier's cost to the store and stays in `shipments.cost`. Pickup orders get neither. The INBUCO `order.created` mapping is documented in `docs/integrations/inbuco-phase2.md`.

## ERP failure and reconciliation

ERP operation states are separate from order statuses. An order remains PENDING on ERP failure and no local SALE movement is created. Retries reuse the existing order ID and number (the INBUCO collection does not document how INBUCO deduplicates a repeated ID). Accepted ERP results survive local transaction rollback. A failed local confirmation after acceptance reports `ERP_ACCEPTED_LOCAL_CONFIRMATION_FAILED`; retry completes the local transaction without resending the accepted order.

Concurrent attempts are serialized with the order row and a persistent PROCESSING state. Stuck PROCESSING attempts require operator/provider reconciliation; there is no automatic expiry that could silently resend an operation. Ambiguous ERP outcomes may retry using the same documented idempotent order ID. Cancellation and configuration are frozen during ambiguous/accepted submissions.

## Current provider blockers

Delivery confirmation needs no Logestechs quote or shipment reference (see above). The INBUCO collection documents only the paid/online/delivery values; cash-on-delivery and pickup submissions are refused until `INBUCO_COD_PAYMENT_METHOD`, `INBUCO_UNPAID_ORDER_STATUS` (and `INBUCO_PICKUP_ORDER_TYPE` for pickup) are set to values INBUCO confirms. Unpaid orders are never sent as paid. See `docs/integrations/inbuco-phase2.md`.

Inbuco product reads validate the supplied product/page schema. Category and stock methods are raw reads only: their response schemas are absent. No production catalog/stock synchronization writer, checkpoint job or scheduler is activated.

Shipment creation, status, cancellation and linking are implemented in the Shipment Gateway phase (disabled by default; see `docs/integrations/logestechs-shipment-gateway.md`). The Logestechs return method remains disabled: the collection describes returning an out-for-delivery package, not a delivered customer return.

No inbound Logestechs webhook exists (the collection documents none); INBUCO notifications are unchanged.
