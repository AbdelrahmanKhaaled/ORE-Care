# Deployment checklist (order lifecycle automation)

Nothing here was executed against any shared environment. There is **no automatic deployment**: every step below needs an
operator and an explicit, written deployment approval. Do the test server first, with providers isolated.

## 0. Preconditions (stop if any is unmet)
- [ ] Code reviewed on a review branch; CI green (backend / admin / customer tests, typecheck, lint, builds).
- [ ] Written approval for this deployment (who, when, which environment). No approval → no deploy.
- [ ] Provider isolation for the test server: Logestechs **sandbox** key only, `LOGESTECHS_SHIPMENT_CREATION_ENABLED=false`,
      `LOGESTECHS_WEBHOOK_ENABLED=false`, INBUCO sandbox connection, a test Firebase project. Never production credentials.

## 1. Backup (verified, not just taken)
- [ ] `mysqldump --single-transaction --routines --no-tablespaces <db> > backup.sql` (or the provider snapshot).
- [ ] Restore the backup into a **separate disposable database** and compare row counts / `CHECKSUM TABLE` of `orders`,
      `order_items`, `payments`, `refund_requests`, `_prisma_migrations`. (Rehearsed locally: identical counts and checksums.)
- [ ] Back up `PRIVATE_UPLOADS_DIR` (after-sales evidence photos are personal data) on the same schedule as the database.

## 2. Standalone migration status review
Run status on its own first and read it; do not chain it with deploy. `prisma migrate status` exits **1** when migrations are
pending — that is expected, not a failure to retry.
```
cd backend
DATABASE_URL=<target> npx prisma migrate status
```
Proceed **only** if the output lists exactly the allowlist below as pending, and shows no failed migration, no modified/missing
migration, no drift and no connection error.

**Expected pending allowlist (exactly one):** `20261226120000_order_lifecycle_automation`

Never use `migrate reset`, `db push` or `migrate dev` on a shared database; never edit an applied migration; no blind retry of a
failed deploy (inspect `_prisma_migrations` and the error first).

## 3. Migrate
```
DATABASE_URL=<target> npx prisma migrate deploy
DATABASE_URL=<target> npx prisma migrate status          # must print "Database schema is up to date!" (exit 0)
```
Additive only: nullable/defaulted columns, 4 new tables, unique indexes, 2 foreign keys, enum value `EXCHANGED` appended. No
backfill (historical orders keep NULL lifecycle timestamps; the after-sales engine uses really recorded delivery/collection
times or manual review). Rehearsed on an isolated MySQL 8.0.30: baseline at `20261223120000`, synthetic legacy data, status →
exactly the allowlist pending, deploy OK, status up to date, redeploy no-op, `migrate diff` = no difference, legacy rows intact.

## 4. Environment
| Variable | Test server | Production |
|---|---|---|
| `JOB_WORKER_ENABLED` | `true` (per-instance poller) | `true` on ≥ 1 instance |
| `JOBS_PAUSED` | `false` (set `true` to pause every job execution: poller, immediate runs, admin retries) | `false` |
| `JOB_WORKER_POLL_SECONDS` | `15` | `15` |
| `ORDER_AUTO_COMPLETE_HOURS` | `24` (lower only for a supervised staging test) | `24` |
| `PRIVATE_UPLOADS_DIR` | persistent volume, not web-served, not under `UPLOADS_DIR`, backed up | same |
| `LOGESTECHS_SHIPMENT_CREATION_ENABLED` | `false` until the sandbox create response is verified | `false` until live verification |
| `LOGESTECHS_WEBHOOK_ENABLED` / `_TOKEN` / `_TOKEN_HEADER` or `_TOKEN_FIELD` | `false` until Logestechs confirms the token transport | same |
| `LOGESTECHS_STATUS_POLL_MINUTES` | e.g. `15` | e.g. `15` |
| `NEXT_PUBLIC_API_URL` (customer build) | the test API origin incl. `/api/v1` | production API origin |

Secrets live in the server secret store only; never in the repository, logs or tickets.

## 5. Build
```
npm ci
npm run prisma:validate && npm run prisma:generate
npm run build:backend && npm run build:frontend
NEXT_PUBLIC_API_URL=<api origin>/api/v1 npm run build:customer   # the customer build stops without it (by design)
```

## 6. Deployment order (after approval)
1. Backup + verified restore → 2. standalone status review → 3. `migrate deploy` → 4. deploy backend (job worker starts; set
`JOBS_PAUSED=true` first if you want to inspect before any job runs) → 5. admin → 6. customer → 7. post-deploy checks → 8. resume
jobs (`JOBS_PAUSED=false`). The mobile app can ship later (backend changes are additive).

## 7. Post-deploy checks
- [ ] `npx prisma migrate status` → up to date.
- [ ] Health: `GET /api/health` (database ping) and `GET /api/v1/health`.
- [ ] `GET /api/v1/orders/admin/jobs?status=DEAD` → empty; no growing PENDING backlog.
- [ ] Startup log: job worker started (or `JOBS_PAUSED` warning when intended), push enabled/disabled as expected.
- [ ] Smoke (test customer): fee 20 / 0 / pickup 0; admin confirm without quote; admin cancellation with a reason code from
      both screens; INBUCO sandbox approval → PREPARING automatically; customer tracking shows the timeline.

## 8. Rollback (limitations)
- Application: redeploy the previous build; the additive schema is compatible with the old code. **The migration is not rolled
  back** (no down migration; dropping tables/columns would lose lifecycle data and evidence). Old code ignores the new columns,
  will not auto-complete or auto-prepare, and leaves jobs in `background_jobs` untouched (they resume if the new code returns).
- Behaviour switches without redeploy: `JOBS_PAUSED=true` (all job execution paused, work kept), `LOGESTECHS_SHIPMENT_CREATION_ENABLED=false`,
  `LOGESTECHS_WEBHOOK_ENABLED=false`.
- Outside the queue (not paused by `JOBS_PAUSED`): HTTP requests themselves (status changes, cancellations, the in-request
  notification fast path), admin "Create shipment / Sync / Cancel shipment" buttons, the optional Logestechs status poller
  (`LOGESTECHS_STATUS_POLL_MINUTES`) and the daily INBUCO reconciliation (`ERP_RECONCILIATION_ENABLED`).
- Database: restore from the verified backup only with an explicit decision (it loses everything written since).

## Not verified / missing (must stay explicit)
Customer-web after-sales request UI (not built), Flutter changes and physical push delivery, live INBUCO approval, live
Logestechs create / status / webhook / expected date, real refunds or payouts, legal approval of the draft policy values.
