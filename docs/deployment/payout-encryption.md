# Payout destination encryption (IBAN / e-wallet) — operations guide

Applies to `refund_requests.payout_destination` and `refunds.payout_destination` (the customer's destination for a manual cash-on-delivery refund payout).

## Design
* **AES-256-GCM** (authenticated encryption), implemented in `backend/src/common/utils/payout-crypto.ts` with Node's `crypto`. Random 96-bit IV per value.
* Stored format: `enc:v1:<keyId>:<iv>:<tag>:<ciphertext>` (base64url, ≤ 150 chars, fits the `VARCHAR(255)` column; no schema change).
* **Row binding:** the additional authenticated data is `payout:<table>:<row id>`. A ciphertext copied to another row/table, or any altered byte, fails authentication (`500 PAYOUT_DECRYPTION_FAILED`, generic message, never the value).
* **Masked responses are unchanged**: the API only ever returns `payoutMask` (`•••• 7519`). No endpoint returns the ciphertext.
* **Fail closed:** if no key is configured, saving payout details answers `503 PAYOUT_ENCRYPTION_NOT_CONFIGURED` and **nothing is stored**; plaintext is never written.
* **Decryption is a separate, audited, permission-gated operation** (the only code path that decrypts):
  * `GET /orders/admin/refund-requests/:id/payout-destination` and `GET /orders/admin/refunds/:id/payout-destination`
  * requires the new permission **`REFUNDS_REVEAL_PAYOUT`** (SUPER_ADMIN always passes, like every permission; ADMINs need an explicit grant), and only while a payout can still be made (APPROVED / PROCESSING / FAILED / UNKNOWN; PENDING for `refunds`). After `REFUNDED`/`SUCCEEDED` the value is deleted.
  * the access is written to the audit log (`REFUND_PAYOUT_DESTINATION_REVEALED`: actor, entity, time, IP/user agent context; **never the value**) **before** the value is returned; if the audit write fails the request fails (503) and nothing is disclosed.
  * `Cache-Control: no-store`. The admin UI keeps the value in component state only and drops it when the dialog closes.
* Logs, audit entries and notifications never contain the destination (existing redaction of `destination|iban|payoutDestination` plus tests).

## Configuration (environment only — never in Git or the database)
```
PAYOUT_ENCRYPTION_KEYS="k1:<base64 of 32 random bytes>"
```
Generate: `node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('base64'))"`.
Key ids match `[a-z0-9_-]{1,16}`. The **first** entry encrypts new values; **all** entries decrypt. Store the value in the host's secret manager (systemd credential, Docker/K8s secret, cloud KMS-backed secret). Do not reuse JWT or other secrets. The application reads it per request, so it can be added without a code change; it must be present on every API instance.

## Deployment order (this release)
1. Generate the key, store it in the secret manager, set `PAYOUT_ENCRYPTION_KEYS` on the API hosts **before** the new code serves traffic (otherwise customers get `503` when saving payout details; nothing is lost).
2. Deploy code. Existing plaintext rows stay readable (legacy values pass through `decrypt`).
3. Run the migration of existing rows (see below) and grant `REFUNDS_REVEAL_PAYOUT` (run `npm run permissions:sync -w @ore-care/backend` once so the permission exists; then assign it to the payout operators in the admin permissions screen).

## Migrating existing plaintext
```
npm run payout:encrypt -w @ore-care/backend                # DRY RUN: counters only (legacy, encrypted, other-key)
npm run payout:encrypt -w @ore-care/backend -- --apply     # encrypts legacy plaintext, idempotent, conditional per row
```
Prints counters only, never a value. Re-running changes nothing. A row changed concurrently is skipped (counted `failed`; re-run). Take a database backup first.

## Rotation
1. Create `k2`; set `PAYOUT_ENCRYPTION_KEYS="k2:<new>,k1:<old>"` on every instance (new values use k2, old still decrypt).
2. `npm run payout:encrypt -- --apply --rotate` re-encrypts every k1 value with k2 (idempotent; `failed > 0` means a value could not be decrypted: investigate, do not drop k1).
3. When the report shows `otherKey: 0`, remove `k1` from the environment. Keep the retired key in the secret manager's history for the backup retention period (restored backups still contain k1 ciphertext).
Emergency (suspected key leak): rotate immediately as above, then treat all pre-rotation backups as exposed to the leaked key.

## Retention
The destination exists only between "customer saved it" and "refund REFUNDED/SUCCEEDED", then it is nulled (existing behaviour, tested). Rejected / abandoned requests keep their encrypted destination until you purge it: recommended policy **purge destinations of REJECTED requests and of requests untouched for 90 days** (not automated; decision for the business/legal owner). The mask (last 4 characters) stays for support.

## Recovery
* **Lost key = destinations of pending refunds are unrecoverable** (the data is gone by design). Customers can enter them again (`PUT .../payout` is allowed while REQUESTED/APPROVED/FAILED). Therefore back the key up in two independent secret stores with restricted access (two named custodians).
* Wrong key in the environment: reveal/processing return `500 PAYOUT_DECRYPTION_FAILED` (integrity check), saving still works with the active key. Fix the environment; no data is damaged.
* Database restore: ciphertext restores with the data; it decrypts with the same keys. Restore the key ring that was active at the time of the backup.
* Tampering evidence: any `PAYOUT_DECRYPTION_FAILED` for a value that never changed is a security incident (row copied/edited): do not pay; investigate with the audit log.
