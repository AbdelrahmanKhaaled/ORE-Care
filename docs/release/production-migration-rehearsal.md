# Production migration rehearsal (restored, isolated copy)

**Nothing here touches production.** Do not take or restore a production backup without the owner's explicit approval. The rehearsal host must be isolated from production networks and credentials, and treated as holding sensitive personal and financial data.

## 0. Isolation and data protection
* A separate, firewalled machine/VM (or a laptop Docker container) with **no route to the production database, INBUCO or Logestechs**, and **no production `.env`**.
* MySQL **8.0.x same minor version as production** (`SELECT VERSION();` on production, read-only), `utf8mb4` / `utf8mb4_unicode_ci`, InnoDB. Bind to `127.0.0.1` on a non-default port (the QA container used `3317`).
* Encrypted disk; the dump is deleted (secure wipe) at the end; never copy it to a shared drive/chat/ticket. Preferably **mask personal data on restore**: run the masking script below before anyone else touches the copy.
* The API for the rehearsal runs with: `OTP_PROVIDER=mock` (development only), **no** `INBUCO_*`/`LOGESTECHS_*`/Firebase credentials, `ERP_RECONCILIATION_ENABLED=false`, `LOGESTECHS_SHIPMENT_CREATION_ENABLED=false`, and a rehearsal-only `PAYOUT_ENCRYPTION_KEYS` (never the production key).

## 1. Backup and restoration (on the approved production window, by the DBA)
```
# production host (read-only dump, consistent snapshot, no locks on InnoDB)
mysqldump --single-transaction --routines --triggers --set-gtid-purged=OFF --default-character-set=utf8mb4 -h <prod> -u <readonly-user> -p ore_care_v2 | gzip > ore_care_prod.sql.gz
sha256sum ore_care_prod.sql.gz
# rehearsal host
docker run -d --name orecare-rehearsal -e MYSQL_ROOT_PASSWORD=<random> -p 127.0.0.1:3318:3306 mysql:8.0 --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
mysql -h127.0.0.1 -P3318 -uroot -p -e "CREATE DATABASE rehearsal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
gunzip -c ore_care_prod.sql.gz | mysql -h127.0.0.1 -P3318 -uroot -p rehearsal
```
Optional masking right after restore (rehearsal copy only): `UPDATE users SET full_name=CONCAT('User ',SUBSTR(id,1,8)), email=NULL, phone_number=CONCAT('5',SUBSTR(id,1,8)), phone_e164=CONCAT('+9665',SUBSTR(id,1,8)); UPDATE orders SET customer_name='Masked', customer_phone='0500000000'; UPDATE refunds SET payout_destination=NULL, payout_mask=NULL;` (payout destinations are not needed for the rehearsal).

## 2. Pre-migration integrity checks (save the output)
```
SELECT COUNT(*) orders FROM orders; SELECT status, COUNT(*) FROM orders GROUP BY status;
SELECT COUNT(*) FROM order_items; SELECT COUNT(*) FROM payments; SELECT COUNT(*) FROM order_status_history; SELECT COUNT(*) FROM erp_order_submissions; SELECT COUNT(*) FROM refunds;
SELECT SUM(total_amount) FROM orders; SELECT SUM(amount) FROM payments;
CHECKSUM TABLE orders, order_items, payments, order_status_history, erp_order_submissions, refunds;
SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY finished_at DESC LIMIT 3;   -- last applied: 20261216120000_shipping_settings
-- orders the new gate affects:
SELECT COUNT(*) FROM orders o JOIN erp_order_submissions s ON s.order_id=o.id WHERE o.status='CONFIRMED' AND s.erp_confirmed_at IS NULL;
```
`DATABASE_URL=mysql://root:<pw>@127.0.0.1:3318/rehearsal npx prisma migrate status` must list exactly one pending migration: `20261223120000_erp_approval_gate_refund_requests`.

## 3. Migration
```
DATABASE_URL=mysql://root:<pw>@127.0.0.1:3318/rehearsal npx prisma migrate deploy
```
Record the duration (the DDL is two nullable columns and three new tables: instant / metadata-only; no table copy, no row rewrite).

## 4. Post-migration integrity checks
* Re-run every query of section 2: all counts, sums and `CHECKSUM TABLE` of the five pre-existing tables must be **identical** (the two altered tables gain a column, so their checksum can differ; compare counts and a column-wise checksum, e.g. `SELECT MD5(GROUP_CONCAT(id,status ORDER BY id)) FROM orders`).
* `npx prisma migrate status` = up to date; `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` = no difference.
* `SELECT COUNT(*) FROM refund_requests, refund_request_items, refund_request_history` = 0; FKs: `SELECT constraint_name, delete_rule FROM information_schema.referential_constraints WHERE constraint_schema='rehearsal' AND table_name LIKE 'refund_request%'`.
* Payout encryption dry run: `PAYOUT_ENCRYPTION_KEYS=<rehearsal key> npm run payout:encrypt` (counters only), then `-- --apply`, then re-run: second run must report 0 changes.

## 5. Legacy ERP approval dry run (read-only by default)
```
DATABASE_URL=...rehearsal npm run erp:approval-audit -w @ore-care/backend -- --notes > approval-report.json
```
Report fields: `counts` per classification, per-order `findings` (order numbers only), `legacyNotes`. Classifications:
| class | meaning | action |
|---|---|---|
| `ALREADY_APPROVED` | `erp_confirmed_at` already set | none |
| `BACKFILLABLE_PROCESSED_UNPERSISTED` | an authenticated `order.confirmed` event shows the approval was processed but the column is empty | `--apply` records it |
| `BACKFILLABLE_RECEIVED_WHILE_PENDING` | an authenticated event for this order failed with `ORDER_NOT_CONFIRMED_LOCALLY` (old code refused to record it) | `--apply` records it |
| `NO_EVIDENCE` | no stored approval | **not approved**: operators wait for INBUCO's `order.confirmed` (ask INBUCO to resend if overdue) |
| `NOT_SUBMITTED` | no accepted `order.created` | not approved; investigate the submission |
Review the list with the operations owner. `--apply` (rehearsal copy first) only writes `erp_confirmed_at` (+ releases the reservation, like a live approval), is idempotent, never changes a status and never approves an order without a stored event. The same command is later run against production only after approval, dry run first.
Legacy notes: `legacyNotes.distinctVisible` lists every distinct historical note that remains customer-visible; the owner confirms none is internal before release. System strings written by the old code (`Confirmed by INBUCO`, `Customer confirmed receipt`, `Delivered (Logestechs: …)`, `Cancelled by INBUCO…`) are hidden at read time; no row is changed.

## 6. Application compatibility checks (against the rehearsal copy)
* Start the API with the rehearsal env (`npm run dev -w @ore-care/backend` with `NODE_ENV=development`), then: `GET /health/ready`; admin login; open an existing CONFIRMED, PREPARING and DELIVERED order (detail renders, `erpApproval`, `canRequestRefund`, `pickup.branch` present, legacy notes filtered); try `CONFIRMED → PREPARING` on an unapproved CONFIRMED order (expect 409 `ERP_ORDER_APPROVAL_REQUIRED`) and on an approved one (200 — **only on the rehearsal copy**).
* Run the real-MySQL suite against the rehearsal database **only with a throw-away copy of it**: `QA_DATABASE_URL=… npx vitest run -c vitest.mysql.config.ts` (the config accepts only `127.0.0.1:3317/qa_*`; restore the dump into `qa_rehearsal` on the 3317 container to use it).
* Smoke the old frontends against the new API (backward compatibility): existing admin/customer builds from the previous release.

## 7. Rollback and recovery drills
* **Application rollback:** redeploy the previous backend build against the migrated rehearsal DB; run the previous test suite's smoke (orders list/detail/confirm). Expected: works (the additive schema is ignored).
* **Schema rollback** (only when `refund_requests` is empty) per `docs/release/erp-gate-refunds-runbook.md`; verify with `migrate diff` that the schema equals the previous one.
* **Restore drill:** drop the rehearsal DB, restore the dump again, time it (this is the production recovery-time estimate).
* Wipe: stop the container, `docker rm -v`, securely delete the dump and report.

## 8. Go/no-go record
Attach: pre/post counts, migration duration, `migrate status/diff` output, approval-report.json (counts), compatibility smoke results, restore time. Production proceeds only on the owner's explicit approval.
