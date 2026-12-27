# Order event history and auditability

One table, `order_status_history`, extended additively (migration `20261226120000_order_lifecycle_automation`):

| Column | Meaning |
|---|---|
| `from_status`, `to_status` | Status before / after (equal for same-status lifecycle events) |
| `event_type` | `STATUS_CHANGED` (default; every pre-existing row) or `ORDER_COMPLETED`, `EXPECTED_DELIVERY_UPDATED`, `SHIPMENT_CREATED`, `SHIPMENT_UPDATE`, `SHIPMENT_EXCEPTION`, `SHIPMENT_CREATION_FAILED`, `AFTER_SALES_REQUESTED`, `AFTER_SALES_UPDATED`, `COMPLETION_BLOCKED` |
| `note` | **Customer-visible** note (admin status note, customer's own cancellation reason) — shown in tracking and sent in the notification |
| `internal_note` | Operational text, never serialized to customers |
| `source` | `ADMIN`, `CUSTOMER`, `INBUCO`, `LOGESTECHS`, `SCHEDULER`, `SYSTEM` |
| `actor_type`, `changed_by` | `ADMIN` / `CUSTOMER` / `PROVIDER` / `SYSTEM` and the user id when a person acted |
| `reason_code` | Cancellation reason code |
| `provider_event_id` | e.g. `logestechs:<shipment_event id>` |
| `correlation_id` | Reserved for request correlation (nullable) |
| `related_request_id` | After-sales request id |
| `customer_visible` | `false` → administrators only |
| `metadata` (JSON) | Internal references: ERP invoice number/id, raw/normalized carrier status, completion source, expected date |
| `dedupe_key` (unique, nullable) | Logical-event key: webhook retries and idempotent jobs can never write the same event twice |

Related append-only logs: `shipment_events` (every observed carrier status change, source WEBHOOK/POLL/CREATE/LINK/MANUAL),
`logestechs_webhook_events`, `erp_webhook_events`, `background_jobs`, `refund_request_history`, `admin_audit_logs`.

## Customer view (sanitized)

`GET /orders/:id` → `timeline[]` and `GET /orders/:id/tracking` → `timeline[]`:
`{ type, status, fromStatus, label: { en, ar }, note, occurredAt, expectedDeliveryDate? }` — only `customer_visible` rows of
type `STATUS_CHANGED` or the whitelisted events (`ORDER_COMPLETED`, `EXPECTED_DELIVERY_UPDATED`, `SHIPMENT_UPDATE`,
`AFTER_SALES_REQUESTED`, `AFTER_SALES_UPDATED`). Internal notes, sources, metadata, provider payloads are never returned.
The legacy `statusHistory[]` keeps its exact contract (real transitions only) so old clients do not see duplicates.

## Administrator view

`GET /orders/:id` (admin) adds `operationalTimeline[]`; `GET /orders/:id/timeline` merges order events, carrier events,
webhook deliveries and background jobs (attempts, last error, dead letters) chronologically. Dashboard: *Operational timeline* card.

## Guarantees

* Idempotent producers use `dedupe_key` (`order-completed:<id>`, `auto-preparing:<id>`, `expected-delivery:<id>:<date>`,
  `shipment-event:<id>`, `after-sales:<request>:<step>`).
* Status-change rows are written in the same transaction as the status change and its outbox jobs.
* Admin actions are additionally written to `admin_audit_logs` (status updates, job retries, webhook reprocessing, inspections,
  exchange completion, price-difference settlement, evidence views, payout reveals).
