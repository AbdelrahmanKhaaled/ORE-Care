# Logestechs webhook setup

## Verified contract (provider documentation screenshot "Update your webhook URL and token")

```
PUT {LOGESTECHS_BASE_URL}/secure/integration/webhook
X-API-Key: <LOGESTECHS_API_KEY>
Content-Type: application/json

{ "webhookUrl": "https://YOUR_DOMAIN/YOUR_WEBHOOK_PATH", "webhookPassword": "YOUR_SECURE_WEBHOOK_TOKEN" }
```
200 "Webhook updated" (no body), 400, 401. "Changes where shipment status updates are sent for the customer that owns this API
key, and the token sent with them. Every webhook call after this one uses the new values. `webhookPassword` replaces the current
token; leave it empty to stop sending a token." → **Registration replaces the previous URL and token for the whole API key.**

## NOT verified (blocker for production activation)

* **How the token is sent on inbound calls** (header name? body member? Authorization scheme?). The "Package Status Webhook"
  documentation page was not supplied.
* **The inbound payload schema** (identifier names, status field, event id, timestamps).

Until Logestechs confirms the transport the endpoint stays **disabled** (`503`). Nothing is defaulted or guessed.

## ORE CARE endpoint

```
POST https://<API_HOST>/api/v1/integrations/logestechs/webhook      (also /api/integrations/logestechs/webhook)
```
Proposed production URL (assuming the API host of the deployed backend): `https://ore-care.nodeteam.site/api/v1/integrations/logestechs/webhook`
— confirm the exact public API origin with operations before registering.

Processing: raw body → token check (constant-time) → JSON object check → SHA-256 body hash (duplicate detection) → **persist
`logestechs_webhook_events` + `LOGESTECHS_WEBHOOK` job in one transaction** → `200 { received: true, id }` → job: resolve the
shipment by the documented identifier names (`id`, `barcode`, `invoice`), read the authoritative status (`GET /packages/status`),
apply the mapping (LOGESTECHS_STATUS_MAPPING.md). Unknown shipment → retried ~6 times (creation answer may not be stored yet),
then `UNRESOLVED` (dashboard: *Logestechs webhook deliveries*, reprocess after linking). Persistence failure → `500` (not
acknowledged, provider may resend). Identical re-delivery → `200 { duplicate: true }`.

| Response | When |
|---|---|
| 200 `{ received: true, id }` | persisted |
| 200 `{ received: true, duplicate: true, id }` | identical body already persisted |
| 400 | not JSON / not an object (header-token mode) |
| 401 | wrong / missing token |
| 503 | disabled or token transport not configured |
| 500 | could not persist (deliver again) |

## Stored data and secrecy

Authentication happens first. The stored body (`logestechs_webhook_events.payload`, database only) drops the configured token
member by name (even a non-secret-looking name such as `customProof`), drops credential-like members, and scrubs the token value
from every remaining string. The admin list (`GET /orders/admin/logestechs/webhook-events`) returns only id, status, attempts,
identifiers, raw status, shipment/order ids, sanitized error and timestamps — never the body. Jobs carry only the event id; audit
rows only the event id. Verified with synthetic markers in unit tests and on real MySQL (no marker in any table, log or response).
A duplicate delivery of an unfinished event re-creates its processing job idempotently (covers a lost job row).

## Environment variables

| Variable | Purpose |
|---|---|
| `LOGESTECHS_WEBHOOK_ENABLED` | `true` to accept deliveries (default false) |
| `LOGESTECHS_WEBHOOK_TOKEN` | the `webhookPassword` (random, ≥ 24 chars; secret) |
| `LOGESTECHS_WEBHOOK_TOKEN_HEADER` | header carrying the token (lower-case name), **or** |
| `LOGESTECHS_WEBHOOK_TOKEN_FIELD` | top-level JSON member carrying the token — exactly one of the two |
| `LOGESTECHS_WEBHOOK_URL` | registration script only |
| `LOGESTECHS_BASE_URL`, `LOGESTECHS_API_KEY` | existing |

## Registration (do not run against production outside the release window)

```bash
cd backend
LOGESTECHS_WEBHOOK_URL=https://<api-host>/api/v1/integrations/logestechs/webhook \
LOGESTECHS_WEBHOOK_TOKEN=$(openssl rand -hex 32) \
npm run logestechs:register-webhook            # DRY RUN: prints target, never secrets
npm run logestechs:register-webhook -- --apply # sends PUT /secure/integration/webhook
```
Equivalent curl (sandbox): `curl -X PUT "$LOGESTECHS_BASE_URL/secure/integration/webhook" -H "X-API-Key: $LOGESTECHS_API_KEY" -H 'Content-Type: application/json' -d '{"webhookUrl":"…","webhookPassword":"…"}'`.

## Verification (sandbox)

1. Ask Logestechs for the inbound token transport; set `LOGESTECHS_WEBHOOK_TOKEN_HEADER` or `_FIELD`; deploy; set `LOGESTECHS_WEBHOOK_ENABLED=true`.
2. Register with the sandbox key (`--apply`).
3. Create a sandbox package (an order through INBUCO approval with `LOGESTECHS_SHIPMENT_CREATION_ENABLED=true`).
4. Trigger a status change in the Logestechs sandbox; check `GET /api/v1/orders/admin/logestechs/webhook-events` → `PROCESSED`, the order's *Operational timeline*, and that the stored `payload` shows the real schema (update `extractWebhookIdentifiers` if identifiers are not top-level `id`/`barcode`/`invoice`).
5. Send a request with a wrong token → 401, nothing stored.

## Secret rotation

1. Generate a new token. 2. Deploy the backend with the new `LOGESTECHS_WEBHOOK_TOKEN` (deliveries with the old token now get
401 and are retried by the provider if it retries; **whether Logestechs retries is undocumented** — rotate in a quiet window).
3. Immediately run the registration with the new token. 4. Verify one delivery. Polling (`LOGESTECHS_STATUS_POLL_MINUTES`)
covers events missed during the switch.

## Rollback

Set `LOGESTECHS_WEBHOOK_ENABLED=false` (deliveries → 503, nothing applied) and rely on polling; or re-register the previous
URL/token (`--apply`); or register an empty `webhookPassword` only if instructed by Logestechs. Persisted deliveries stay
available for audit.
