# Logestechs Shipment Gateway

> **Update (2026-12-26, order lifecycle automation):** creation no longer requires a quote (the create description: "Missing
> ids are filled in automatically", the cost comes from the account's rates). After INBUCO's `order.confirmed` the order moves
> to PREPARING automatically and a durable `SHIPMENT_CREATE` job creates the package (city name + SPL short address in the
> address text, outstanding COD amount). Status mapping, the inbound webhook (disabled until the token transport is confirmed),
> handover / delivery / exception handling and expected delivery: see `docs/order-lifecycle/LOGESTECHS_STATUS_MAPPING.md` and
> `LOGESTECHS_WEBHOOK_SETUP.md`. Statements below about "approval never moves the order", "only DELIVERED_TO_RECIPIENT is
> mapped" and "no webhook" are superseded.

Source of truth: [`Logestechs API copy.postman.json`](./Logestechs%20API%20copy.postman.json). It documents **request shapes only**: no response schemas, no status values, an empty *Webhooks* folder, and `shipmentType` appears only as `"COD"`. Everything below marks what is documented, what was observed with a read-only call, and what is unverified.

> **Status (2026-12-16): optional, disconnected from pricing and confirmation.** The customer shipping fee comes only from the admin
> Shipping Settings (`docs/api/shipping-settings.md`) and is stored on the order at checkout. The gateway is kept (backend endpoints,
> package creation, status sync/poll, cancel, link, admin shipment panel) but it no longer prices orders, is not required to
> confirm an order, never overwrites `delivery_fee`, and does not block dispatch when no package exists. The dashboard's former
> "Shipment configuration / Calculate shipping cost" step was removed from order confirmation, so a new quote can only be created
> through `POST /orders/{id}/shipment-cost`. Automatic package creation still needs a VALID quote, so without one it is skipped.

## Architecture

| Piece | File |
| --- | --- |
| Client (all provider calls, response extractors) | `backend/src/modules/integrations/logestechs.client.ts` |
| Quote service (Phase 3, unchanged) | `.../shipping-quote.service.ts` |
| Shipment service (create, status, cancel, link, poll) | `.../shipment.service.ts` |
| Admin routes | `.../shipping.routes.ts` |
| Handoff subscriber (`order.preparing`) | `backend/src/app.ts` |
| Status poller (optional) | `backend/src/server.ts` |
| Admin UI | `frontend/src/features/orders/components/shipment-status-panel.tsx` (+ existing `shipment-configuration.tsx`) |

The browser only talks to ORE CARE. `LOGESTECHS_API_KEY` is sent as `X-API-Key` by the backend only.

## Environment variables (names only)

| Variable | Purpose |
| --- | --- |
| `LOGESTECHS_BASE_URL` | e.g. `https://apisv5.logestechs.com/api` |
| `LOGESTECHS_API_KEY` | secret, server only |
| `LOGESTECHS_QUOTE_TTL_MINUTES` | quote freshness shown for an optional quote (default 1440); confirmation no longer uses quotes |
| `LOGESTECHS_SHIPMENT_CREATION_ENABLED` | `true` to create real packages (default **false**) |
| `LOGESTECHS_STATUS_POLL_MINUTES` | poll active shipments every N minutes (default off) |

## Data flow per API

| API | Sent | Stored | Consumed by |
| --- | --- | --- | --- |
| `GET /secure/integration/address/regions`, `/regions/{id}/cities`, `/cities/{id}/villages`, `/cities`, `/villages` | search/paging | not stored (10 min in-process cache) | Admin region → city → village selects; every ID is re-validated server side (city ∈ region, village ∈ city) |
| `GET /packages/service-type`, `/vehicle-types`, `/parcel-types` | – | selected IDs kept in `shipments.configuration` | optional selects; sent as `pkg.{parcelTypeId,vehicleTypeId,serviceTypeId}` only if the admin chose them |
| `POST /packages/cost` | origin/destination region, village, optional package fields | `shipments.cost`, `quote_*`, `configuration` | carrier cost to the store only. Never the customer `delivery_fee`, never INBUCO `order.shipping`, not required for confirmation |
| `POST /packages` | see mapping below | `external_id`, `barcode`, `invoice`, `create_request`, `create_response`, `provider_created_at`, `create_attempts` | dispatch guard (`ensureShipment`), admin panel, later status/cancel |
| `GET /packages/status` | one of `id`/`barcode`/`invoice` | `provider_status`, `status_response`, `status_synced_at` | admin panel, `DELIVERED_TO_RECIPIENT` mapping |
| `PUT /packages/cancel` | one identifier | `cancel_status`, `cancelled_at`, `cancel_response`, `cancel_last_error` | admin order cancellation, admin panel |

Failures of any call (4xx, 5xx, timeout, network, malformed JSON, invalid shape) are raised as 503 with a redacted provider message; nothing is recorded as success.

## Lifecycle

```
PENDING  admin confirms (no quote needed) → INBUCO order.created (PROCESSED)
CONFIRMED → INBUCO order.confirmed → PREPARING → internal order.preparing
   → [DELIVERY only, creation enabled, a VALID quote exists] POST /packages → identifiers persisted (without a quote: skipped, info log)
admin dispatches (PREPARING → OUT_FOR_DELIVERY; a package is optional. Blocked only while a creation outcome is PROCESSING/UNKNOWN
   (409 SHIPMENT_OUTCOME_UNKNOWN: sync or link it first) or when the package was cancelled at Logestechs)
status refresh/poll → DELIVERED_TO_RECIPIENT on an OUT_FOR_DELIVERY order → DELIVERED (existing transition, payment marked paid)
```

Creation requires: `DELIVERY`, status `PREPARING`, INBUCO submission `SUCCEEDED`, a `VALID` persisted quote (not re-calculated; TTL is not re-checked at this stage), and a COD payment. Pickup orders never reach the provider.

### Create request mapping (`POST /packages`)

| Provider field | ORE CARE source |
| --- | --- |
| `receiverName` / `receiverPhone` | `order_deliveries.recipient_name` / `recipient_phone` (phone sent as stored) |
| `shipmentType` | `"COD"` (only documented value); non-COD orders are refused |
| `cod` | stored `total_amount` (items − discounts + shipping + 5 SAR COD fee) |
| `destinationAddress.addressLine1` | street, building, floor, apartment, landmark |
| `destinationAddress.cityId` / `villageId` | provider IDs saved with the accepted quote |
| `pkg.*TypeId` | only if selected at quote time |
| `originAddress` | **omitted**: the collection says the account's own address is then used |

### Idempotency

1. Compare-and-swap on `shipments.operation_status` inside a transaction claims the attempt (`PROCESSING`, `create_attempts + 1`). A concurrent caller gets 409.
2. A persisted package is returned unchanged; duplicate `order.confirmed` or repeated clicks never call the provider again.
3. Outcome mapping: explicit 4xx → `FAILED` (retry allowed). Timeout, network error, 5xx, malformed JSON, or a 200 without identifiers → `UNKNOWN`: automatic and manual creation are **blocked**, because a package may exist.
4. `UNKNOWN`/`FAILED` is reconciled by an admin who supplies the id/barcode/invoice found in Logestechs (`POST /orders/:id/shipment/link`); it is verified through `GET /packages/status` before linking. `unique(provider, external_id)` and `unique(provider, barcode)` stop one package being linked to two orders.

### Status

Statuses observed via read-only `GET /packages/statuses` (not in the collection): `APPROVED_BY_CUSTOMER_CARE_AND_WAITING_FOR_DISPATCHER`, `CANCELLED`, `SCANNED_BY_DRIVER_AND_IN_CAR`, `SCANNED_BY_HANDLER_AND_UNLOADED`, `DELIVERED_TO_RECIPIENT`, `POSTPONED_DELIVERY`, `RETURNED_BY_RECIPIENT`, `COMPLETED`, `DELIVERED_TO_SENDER`, `SWAPPED`, `BROUGHT`.
Only `DELIVERED_TO_RECIPIENT` is mapped to ORE CARE (→ `DELIVERED`, and only when the admin already dispatched the order). All others are stored and shown, never mapped. An answer that is not exactly one known key is stored raw and the previous status is kept.

### Cancellation

The collection: only packages awaiting customer-care approval or dispatcher assignment can be cancelled. Admin cancellation of an INBUCO-accepted order (CONFIRMED/PREPARING) now cancels the Logestechs package **first**; if the stored provider status is a known later status the request is refused locally, otherwise the provider decides and its rejection is returned with the order left unchanged; then INBUCO `order.cancelled`, then the local cancel. Repeats are idempotent. A cancelled package cannot be dispatched. An INBUCO-initiated `order.cancelled` (inbound) does not cancel the package: use *Cancel Logestechs shipment* in the panel.

## Endpoints (ORE CARE, staff only, `orders.update`)

`POST /orders/:id/shipment`, `/shipment/sync-status`, `/shipment/cancel`, `/shipment/link` (body: exactly one of `id`, `barcode`, `invoice`). Each returns the refreshed order and writes an audit entry. Lookups and `shipment-cost` are unchanged.

## Database (migration `20261204120000_logestechs_shipment_gateway`)

Additive columns on `shipments`: `create_request`, `create_response`, `create_attempts` (default 0), `provider_created_at`, `status_response`, `status_synced_at`, `cancel_status`, `cancel_response`, `cancelled_at`, `cancel_last_error`. No data changes, no new tables. Not applied automatically anywhere.

## Testing

`backend/tests/modules/orders/shipment-gateway.test.ts` (31 tests, mocked transport), existing `shipping-quotes.test.ts` (lookups, quote), `provider-contracts.test.ts`, the INBUCO suites (regression), and `shipment-status-panel.test.tsx`. Provider answers in tests are fixtures, **not** captured provider responses. No real package was created or cancelled during development; only read-only GETs (`/packages/statuses`) were executed live.

## Known provider contract gaps (unverified until the test server)

1. **Create response** is undocumented. Identifiers are read from top-level `id`, `barcode`, `invoice` (the names the status/cancel endpoints accept). A different shape yields `UNKNOWN`, never success. This is why creation ships disabled.
2. `shipmentType` for prepaid orders is undocumented (Paymob phase). Whether `cod` should include the delivery cost is undocumented.
3. `pkg` wrapper vs top-level placement of type IDs, and weight/dimension field names for create, are ambiguous in the collection; weight/dimensions are not sent.
4. No field exists to carry the ORE CARE shipment `reference`, so a timed-out creation cannot be found by it; reconciliation is manual.
5. Origin region chosen for the quote is not sent on create (`originAddress` omitted).
6. Phone format accepted by the provider (`0599999999` in the example vs stored value).
7. Status response shape, cancel response shape, and success semantics of cancel are undocumented.
8. **Webhooks**: none documented, none implemented; polling/manual refresh is used.
9. **AWB** (`POST /packages/awb`): response format (PDF vs JSON) undocumented and ORE CARE has no AWB workflow, so it is not integrated.
10. **Return** (`PUT /packages/return`): the endpoint targets packages out for delivery, not post-delivery customer returns; the existing return flow stays disabled.

## Deployment steps (test server)

1. Review and apply the migration to the **test** database only (`prisma migrate deploy`).
2. Set `LOGESTECHS_BASE_URL`, `LOGESTECHS_API_KEY`; keep `LOGESTECHS_SHIPMENT_CREATION_ENABLED=false`.
3. Verify quote flow, then with a test account set it `true`, create one delivery order through the whole lifecycle, and check the stored `create_response`. If identifiers are not top-level `id`/`barcode`/`invoice`, adjust `extractPackageIdentifiers` (single function) before enabling in production.
4. Verify status refresh and cancel on that package; then optionally set `LOGESTECHS_STATUS_POLL_MINUTES`.
