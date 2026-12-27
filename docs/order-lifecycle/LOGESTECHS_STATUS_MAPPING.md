# Logestechs status mapping

Source of raw keys: read-only `GET /secure/integration/packages/statuses` (observed); the Postman collection documents the
endpoint but **no values and no semantics**. Every row below is therefore `verified: false` until Logestechs confirms it in
writing. Code: `backend/src/modules/integrations/logestechs-status-mapping.ts` (single place to change).

Raw status → `shipments.provider_status`; semantic status → `shipments.normalized_status`; each change → `shipment_events`.

| Raw Logestechs status | Semantic status | Order effect | Final | Customer-visible |
|---|---|---|---|---|
| `APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER` | AWAITING_PICKUP | none (still cancellable at the carrier) | no | no |
| `SCANNED_BY_DRIVER_AND_IN_CAR` | COLLECTED_BY_CARRIER | **HANDOVER**: `handed_over_at` (first time), PREPARING → OUT_FOR_DELIVERY | no | status change |
| `SCANNED_BY_HANDLER_AND_UNLOADED` | IN_TRANSIT | **HANDOVER** (implies possession) | no | status change |
| `POSTPONED_DELIVERY` | FAILED_ATTEMPT | timeline entry + `ORDER_DELIVERY_POSTPONED` notification | no | yes |
| `DELIVERED_TO_RECIPIENT` | DELIVERED | **DELIVERED**: carrier `delivered_at`, order → DELIVERED (from OUT_FOR_DELIVERY or PREPARING), 24-hour window opens once | no | status change |
| `RETURNED_BY_RECIPIENT` | REFUSED | **EXCEPTION** (`exception_reason=CARRIER_RETURNED_BY_RECIPIENT`), admin-only timeline entry | yes | no |
| `DELIVERED_TO_SENDER` | RETURNED_TO_SENDER | **EXCEPTION** | yes | no |
| `CANCELLED` | CANCELLED | **EXCEPTION** — the order is NOT cancelled automatically (stock, payment, ERP need a decision) | yes | no |
| `COMPLETED` | CLOSED | none if the order was delivered; **EXCEPTION** `CARRIER_CLOSED_WITHOUT_DELIVERY` otherwise. Never read as a delivery | yes | no |
| `SWAPPED` | OTHER | **EXCEPTION** (meaning undocumented) | no | no |
| `BROUGHT` | OTHER | **EXCEPTION** (meaning undocumented) | no | no |
| anything else | UNKNOWN | stored raw (`status_response`), previous status kept, nothing changes | no | no |

Semantic categories with **no observed key** (cannot be mapped until Logestechs documents one): `OUT_FOR_DELIVERY` (a distinct
"with the courier for the last mile" state), `RETURNING_TO_SENDER`, `LOST`, `DAMAGED`. Policy 4.6 (lost/damaged → reship or
full refund) is handled by an administrator through the exception path and the after-sales workflow.

## Rules

* Only `DELIVERED_TO_RECIPIENT` delivers an order. Unknown statuses never complete anything.
* Returned / refused / cancelled / closed-without-delivery are never treated as success; automatic completion is suspended
  while `exception_reason` is set.
* Out-of-order safety: the webhook body is only a trigger; the authoritative status is re-read from `GET /packages/status`, and
  order transitions are forward-only. Re-observing a delivery heals a missed transition but never restarts the window.
* Concurrency: a status change is recorded by a compare-and-swap on the stored raw status (webhook + poll observe it once).

## Expected delivery

Field `expectedDeliveryDate` (name from the business requirement; **not in the supplied collection** — verify on the test
server). Read from the create response and from status responses, top level only:

| Value | Interpretation |
|---|---|
| `"YYYY-MM-DD"` | DATE — absolute calendar date (never a number of days); stored as UTC midnight, kind `DATE` |
| ISO date-time with `Z` / offset | DATETIME — absolute instant; customer date = its date in Asia/Riyadh |
| ISO date-time without zone | DATE of its date part |
| number / duration / other | stored raw (`expected_delivery_raw`) only — **not interpreted, no estimate invented** |

Exposed as `expectedDeliveryDate` (order details, tracking, mobile) and announced once per distinct date (timeline
`EXPECTED_DELIVERY_UPDATED` + localized notification). If creation is delayed or fails, the PREPARING notification is sent
without a date and the date follows in its own notification when available.

## Questions for Logestechs

1. Confirm the meaning of every status key above (especially SCANNED_BY_DRIVER_AND_IN_CAR = first pickup from the merchant, and COMPLETED = delivered + COD settled?).
2. Which keys represent lost, damaged, returning-to-sender and out-for-delivery (last mile)?
3. Is `expectedDeliveryDate` returned by `POST /packages` and/or `GET /packages/status`? Format (date, date-time with zone, or days)?
4. Create response schema (identifiers are read from top-level `id`, `barcode`, `invoice`).
5. Response schema of `GET /packages/status/history` (would allow a full carrier timeline).
