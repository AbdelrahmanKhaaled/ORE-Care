# Integration reliability and reconciliation (Phase 9)

Staff-only visibility and recovery for INBUCO and Logestechs operations that are stuck in `PROCESSING` or `UNKNOWN`.
Base path `/api/v1/orders`. Both endpoints need an `ADMIN` or `SUPER_ADMIN` account.

| Endpoint | Permission | Effect |
| --- | --- | --- |
| `GET /orders/admin/integration-operations` | `ORDERS_VIEW` | Read-only. Never audited. |
| `POST /orders/:id/integration/resolve` | `ORDERS_UPDATE_STATUS` | Local state change + one audit row, atomically. |

No provider is ever called by reconciliation and nothing is retried automatically.

## List stuck operations

Query (all optional, unknown keys are rejected with 422): `operation` (`INBUCO_ORDER_CREATE | INBUCO_ORDER_CANCEL | SHIPMENT_CREATE | SHIPMENT_CANCEL`),
`status` (`PROCESSING | UNKNOWN`), `olderThanMinutes` (caller-chosen; the platform defines **no** timeout), `page`, `limit` (max 100).

Each item: `operation, orderId, orderNumber, status, attempts, providerStatus, lastError (<=500 chars), since, ageSeconds, allowedActions`.
Request/response payloads, identifiers sent to providers and credentials are never selected or returned.

## Resolve

```json
{ "operation": "INBUCO_ORDER_CREATE", "outcome": "FAILED", "note": "Checked the INBUCO dashboard: no such order", "confirmNoInFlightRequest": false }
```

* `note` is required (5-300 chars) and is stored in the audit row and in the operation's error column.
* `outcome: FAILED` makes the operation retryable through the normal action (confirm / cancel / create shipment / cancel shipment).
* `outcome: SUCCEEDED` is accepted for INBUCO operations only (the administrator attests INBUCO accepted it, so it is never resent).
  A shipment is never resolved to `SUCCEEDED` here: link the package with `POST /orders/:id/shipment/link` (verified through `GET /packages/status`).
* From `UNKNOWN` always. From `PROCESSING` only with `confirmNoInFlightRequest: true` (the administrator attests no request is still running).
* `SUCCEEDED`, `FAILED` and `PENDING` states are never rewritten: 409 `ALREADY_SUCCEEDED` / `NOTHING_TO_RECONCILE`.
* Identical outcome already recorded (repeat, or another admin won the race): `200`, `changed:false`, **no audit row**.
* A different outcome after the state moved: `409 STATE_CHANGED`.
* Unknown or forged fields (`status`, `actorId`, ...) are rejected with 422; the actor always comes from the token.
* Audit action `INTEGRATION_RESOLVED` (module `ORDERS`): written in the same transaction as the change. If the audit insert fails the change rolls back (500) and a retry works.

## State / action matrix

| System | State | Action | Safe? | Requires external verification? |
| --- | --- | --- | --- | --- |
| INBUCO order.created | PENDING / none | confirm | Yes (CAS claim) | No |
| INBUCO order.created | PROCESSING | normal confirm: blocked 409. Resolve with in-flight attestation | Yes if admin attests | Yes, admin checks INBUCO / logs |
| INBUCO order.created | UNKNOWN | resolve FAILED, then confirm retry (same order id resent) | Resend only after the check | Yes. INBUCO's de-duplication of a repeated id is undocumented |
| INBUCO order.created | UNKNOWN | resolve SUCCEEDED (attested) | Yes, nothing is sent | Yes |
| INBUCO order.created | FAILED | confirm retry | Yes (explicit rejection) | No |
| INBUCO order.created | SUCCEEDED | none, never resent | Yes | No |
| INBUCO order.cancelled | PROCESSING / UNKNOWN / FAILED / SUCCEEDED | same structure as above; SUCCEEDED is never resent | as above | as above |
| Shipment create | PROCESSING | resolve with attestation | Yes if admin attests | Yes (Logestechs panel) |
| Shipment create | UNKNOWN | blind create blocked 409. Link the existing package, or resolve FAILED once Logestechs shows none | Yes | Yes (link is verified through the status endpoint) |
| Shipment create | FAILED | create retry | Yes | No |
| Shipment create | SUCCEEDED | none | Yes | No |
| Shipment cancel | PROCESSING | resolve with attestation | Yes if admin attests | Yes |
| Shipment cancel | UNKNOWN | retry cancel, or resolve FAILED | Retry is idempotent at the provider; unverified | Yes |
| Shipment cancel | FAILED | retry cancel | Yes | No |
| Shipment cancel | SUCCEEDED | none | Yes | No |

## Concurrency guarantees

* Resolve is a compare-and-swap on the state that was read (`UPDATE ... WHERE state = observed`); exactly one caller changes it.
* The INBUCO confirm claim is now also a compare-and-swap on the observed submission state, so a retry cannot overwrite a reconciliation and resend.
* Failure writes of the normal flows (`UNKNOWN` / `FAILED`) are conditional on `PROCESSING`: a late failure never overwrites an administrator's outcome. A late success is still recorded, because the provider really accepted it.
* Proven on real MySQL: no deadlocks, no lock timeouts, no duplicate provider calls, no duplicate audit rows.

## Why reconciliation is not automatic

* INBUCO documents no "what happened to order X" lookup, so UNKNOWN cannot be settled without a human.
* Logestechs `packages/status` needs an identifier we do not have for an unknown create.
* The platform defines no PROCESSING timeout; inventing one risks marking a live request as dead. Stale PROCESSING rows are therefore only surfaced (`olderThanMinutes`, `ageSeconds`).
