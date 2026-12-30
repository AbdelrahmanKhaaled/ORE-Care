# Release runbook: ERP approval gate, status notes, pickup address, post-delivery refund requests

Migration: `20261223120000_erp_approval_gate_refund_requests` (additive: 2 nullable columns, 3 new tables, no row touched).
Validated on an isolated MySQL 8.0.46 container: clean `migrate deploy`, deploy over a database with seeded orders (row counts and checksums
unchanged), `migrate diff` against `schema.prisma` = no difference, FK `RESTRICT`/`CASCADE`, indexes, `DECIMAL(12,2)`, utf8mb4_unicode_ci, InnoDB.

## Deployment sequence
0. **Before anything else (new in this release): payout encryption.** Generate the key and set `PAYOUT_ENCRYPTION_KEYS` on every API host from the secret manager (`docs/deployment/payout-encryption.md`). Without it, customers cannot save payout details (503, nothing stored).
1. Back up the production database (standard snapshot). Announce a short window (no downtime needed; the migration is instant DDL).
2. `cd backend && npx prisma migrate status` (must list only `20261223120000_…` as pending), then `npx prisma migrate deploy` from the release host (never from a laptop).
3. Deploy the **backend** (new image/`dist`). Old frontends keep working: every API change is additive. Smoke: `GET /api/v1/health/ready`, an admin `GET /orders/admin/refund-requests` (200, empty), `GET /orders/:id` shows `erpApproval` / `canRequestRefund`.
4. Deploy the **admin dashboard**, then the **customer website** (both read the new fields and degrade gracefully without them).
5. Mobile apps can adopt the new fields at their own pace (`docs/api/mobile-backend-integration-checklist.md`, section 6b).
5b. Post-deploy one-offs (backend host, release window): `npm run permissions:sync -w @ore-care/backend` (creates `REFUNDS_REVEAL_PAYOUT`; assigns nothing), assign it to the named payout operators, then `npm run payout:encrypt -w @ore-care/backend` (dry run) and, after reviewing the counters, `-- --apply`. Finally `npm run erp:approval-audit -w @ore-care/backend -- --notes` (dry run) and hand the `NO_EVIDENCE` list to operations; `--apply` only after the owner approves the evidence-backed list.
6. Operational checks after release: (a) orders currently `CONFIRMED` WITHOUT an INBUCO approval can no longer be moved to `PREPARING` until INBUCO's `order.confirmed` arrives; list them with
   `SELECT o.order_number FROM orders o JOIN erp_order_submissions s ON s.order_id=o.id WHERE o.status='CONFIRMED' AND s.erp_confirmed_at IS NULL;` and tell the operators. (b) Make sure `INBUCO_NOTIFY_KEY`, `INBUCO_WEBHOOK_SECRET`, `INBUCO_CONNECTION_ID` are set (unchanged). Do **not** enable ERP reconciliation as part of this release.
7. Do not change OTP settings or any other environment variable for this release.

## Rollback
* **Application rollback is safe at any time**: the previous backend/frontends ignore the new tables and columns. Caveat: the previous backend moves an order to `PREPARING` automatically when INBUCO's `order.confirmed` arrives (the gate disappears), and legacy system notes in `note` become visible again.
* **Keep the migration** (preferred). It is additive and harmless to old code.
* Dropping the schema changes is only acceptable while no refund request exists (`SELECT COUNT(*) FROM refund_requests;` = 0). Then, in this order:
  `DROP TABLE refund_request_history; DROP TABLE refund_request_items; DROP TABLE refund_requests; ALTER TABLE erp_order_submissions DROP COLUMN erp_approval_branch_id; ALTER TABLE order_status_history DROP COLUMN internal_note;` and delete the row of the migration from `_prisma_migrations`. If refund requests exist, **do not drop**: they are financial records; roll back the application only.
* A refund already marked `REFUNDED` represents a real manual payout: never delete or edit it during a rollback.

## Residual risks / business decisions
See `docs/api/refund-requests.md` (BUSINESS DECISIONS REQUIRED) and `docs/release/business-decisions-required.md` items 20–27. Notable engineering notes:
* The INBUCO `order.confirmed` payload's `branchId` is stored but **not** compared with the branch ORE CARE sent (its meaning is undocumented).
* Payout destinations (IBAN / e-wallet) are stored in plaintext until the payout completes (same as the existing refund flow; no KMS in the repository). They are masked in every API response, excluded from audit logs, notifications and logs.
* Real Logestechs shipment creation was not exercised against the provider (disabled in QA); duplicate prevention relies on the existing idempotent creation and on the single conditional `CONFIRMED → PREPARING` transition (verified: one history row and one `order.preparing` event per order under 30 racing attempts on real MySQL).

## Re-running the QA suites
* Isolated MySQL: `docker run -d --name orecare-qa-mysql -e MYSQL_ROOT_PASSWORD=… -p 127.0.0.1:3319:3306 mysql:8.0`, create `qa_e2e`, `DATABASE_URL=… npx prisma migrate deploy`.
* Concurrency suite: `QA_DATABASE_URL=mysql://root:…@127.0.0.1:3319/qa_e2e npx vitest run -c vitest.mysql.config.ts` (refuses any other host/port).
* E2E: start `backend/tests/mysql/qa-server.ts` (stubbed INBUCO/Logestechs), the admin on `:3102` and the customer site on `:3103` with `NEXT_PUBLIC_API_URL=http://localhost:4002/api/v1`, then `npx playwright test -c qa/playwright.config.ts` with the same `QA_DATABASE_URL`, on a freshly migrated database. Set `QA_SHOTS` to a folder to keep the documentation screenshots unchanged.
