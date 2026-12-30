# Phase 06 — Deployment and rollback guide

For the person who deploys to the existing ORE Care **test server**. State of 30 December 2026.

**Prepared, not executed.** Nobody connected to the server. Every step needs the owner's approval for exactly this deployment.

What is said here about the server comes from earlier reports and one committed file, and **must be checked first**: Ubuntu-like system with Apache, PM2, Node.js 22, MySQL 8.0.46. The committed `ore-care.nodeteam.site.conf` sends one address to port 9765. Ports, folders and names of the other parts are unknown. NGINX is not assumed.

Replace everything in `<…>`. Commands are for Bash on the server.

## 0. Before you start

| Needed | |
|---|---|
| Commit on GitHub, chosen by the owner | `<RELEASE_COMMIT>` |
| Window of about two hours, users of the test server informed | |
| **Testers of the mobile app informed:** today's app can crash on the new version | |
| Database user who may change tables | |
| Free disk space: three times the database, plus 5 GB | |
| Second person for the go or no-go after step 7 | |

Set these once, without passwords:

```bash
set -u
LIVE=<folder of the running version>
NEW=<parent folder>/ore-care-$(date +%Y%m%d)
BACKUP=<folder outside the web root>/$(date +%Y%m%d-%H%M)
DB=<database name>
CNF=<file with MySQL user and password, mode 600>
API=http://127.0.0.1:<API port>/api/v1
```

`CNF` has the form `[client]`, `user=…`, `password=…`. This way the password appears neither in the history nor in the list of processes.

## 1. Look, change nothing

```bash
node -v; npm -v; mysql --defaults-extra-file=$CNF -e 'SELECT VERSION()'
pm2 list; pm2 describe <each process> | grep -E 'script path|exec cwd|exec mode|instances|restarts|max memory'
apachectl -S; sudo ss -ltnp | grep -E 'node|mysqld|apache'
df -h; free -m; uptime
curl -s -w '\n%{http_code}\n' $API/health/ready
```

Write down which PM2 process belongs to API, dashboard and store. If the store or the dashboard runs elsewhere, for example on Vercel, steps 6 and 10 apply there.

**The names of the settings, without values:**

```bash
grep -oE '^[A-Z0-9_]+=' $LIVE/backend/.env | sort
grep -E '^(NODE_ENV|JOB_WORKER_ENABLED|JOBS_PAUSED|SKIN_ROUTINE_ENABLED|PERSONALIZED_RECOMMENDATIONS_ENABLED|LOGESTECHS_SHIPMENT_CREATION_ENABLED|ERP_RECONCILIATION_ENABLED)=' $LIVE/backend/.env
grep -E '^(UPLOADS_DIR|PRIVATE_UPLOADS_DIR|FIREBASE_SERVICE_ACCOUNT_PATH)=' $LIVE/backend/.env
```

**Stop** if Node.js is older than 22.12, less than 5 GB is free, or `health/ready` is not 200.

## 2. Which version is running

```bash
cd $LIVE && git rev-parse HEAD && git status --short && git stash list
git diff > ~/ore-care-local-changes-$(date +%Y%m%d).patch
```

**Is it `4188409`?** If it is older, the steps of the releases in between are needed too: `docs/release/erp-gate-refunds-runbook.md` and `docs/deployment/payout-encryption.md` (the setting `PAYOUT_ENCRYPTION_KEYS`). More migrations are then pending than listed here. General requirements: `docs/deployment/backend-release-checklist.md`.

The server may have **local changes**. Compare each with the new version and decide with the owner. Never discard them with `reset`, `checkout` or `clean`. Because the new version goes into its own folder, they stay untouched.

## 3. Back up

```bash
umask 077; mkdir -p $BACKUP
mysqldump --defaults-extra-file=$CNF --single-transaction --quick --routines --triggers --events --hex-blob --set-gtid-purged=OFF $DB | gzip > $BACKUP/db.sql.gz
gunzip -t $BACKUP/db.sql.gz && zcat $BACKUP/db.sql.gz | tail -1      # must say "Dump completed"
cp -p $LIVE/backend/.env $BACKUP/backend.env
tar -czf $BACKUP/uploads.tgz -C <folder that holds them> <uploads> <private uploads>
pm2 save; cp ~/.pm2/dump.pm2 $BACKUP/; cp -r /etc/apache2/sites-enabled $BACKUP/apache
sha256sum $BACKUP/*.gz $BACKUP/*.tgz > $BACKUP/SHA256SUMS
```

The backup contains customer data and secrets. Copy it, encrypted, to a second place that only authorised people can open. Never put it on GitHub.

## 4. Prove that the backup works

On **another** MySQL 8.0.46, for example on an internal computer. If only this server is available, use a new database with another name and a user without rights to the real one.

```bash
R=orecare_rehearsal
mysql --defaults-extra-file=$RCNF -e "CREATE DATABASE $R CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
time (zcat $BACKUP/db.sql.gz | mysql --defaults-extra-file=$RCNF $R)
mysql --defaults-extra-file=$RCNF $R -e "SELECT COUNT(*) FROM users; SELECT COUNT(*), SUM(total_amount) FROM orders; SELECT COUNT(*) FROM products"
```

`RCNF` belongs to the rehearsal database. Note the time: it is how long a recovery takes.

## 5. New version into its own folder, and rehearse the migration

```bash
git clone <repository> $NEW && cd $NEW && git checkout --detach <RELEASE_COMMIT>
npm ci
cd backend
read -rs -p 'Rehearsal DATABASE_URL: ' DATABASE_URL; export DATABASE_URL
npx prisma migrate status
time npx prisma migrate deploy
npx prisma migrate deploy        # "No pending migrations to apply."
npx prisma migrate status
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code; echo $?
unset DATABASE_URL
```

There is no `.env` in the new folder yet, on purpose: a forgotten address cannot reach the real database.

Compare the counts of step 4 again. Everything else about the rehearsal is in [database and migrations](PHASE_06_DATABASE_AND_MIGRATIONS.md#rehearsal-on-a-copy-of-production). **Without a successful rehearsal, stop here.**

## 6. Settings and build

```bash
cp -p $LIVE/backend/.env $NEW/backend/.env
```

| Setting in `backend/.env` | Value |
|---|---|
| `SKIN_ROUTINE_ENABLED` | `false`, or leave it out |
| `PERSONALIZED_RECOMMENDATIONS_ENABLED` | `false`, or leave it out |
| `UPLOADS_DIR`, `PRIVATE_UPLOADS_DIR`, `FIREBASE_SERVICE_ACCOUNT_PATH` | **Absolute paths** to the existing folders and file. A relative path would lead into the new, empty folder |
| Everything else: INBUCO, Logestechs, WhatsApp, Firebase, payment, jobs | **Unchanged.** Switch nothing on or off |

The new version needs no other setting. Copy the settings of dashboard and store as well; `NEXT_PUBLIC_API_URL` is built in, so it must be right **before** the build.

```bash
cd $NEW && npm run build:backend && npm run build:frontend && npm run build:customer
```

Build one after the other. With less than 3 GB of free memory, build on another Linux computer with the same Node.js version.

## 7. Check the migrations of the real database

```bash
cd $NEW/backend && npx prisma migrate status
mysql --defaults-extra-file=$CNF $DB -e "SELECT migration_name, LEFT(checksum,12), finished_at, rolled_back_at FROM _prisma_migrations ORDER BY migration_name"
```

The pending list must be the same as in the rehearsal. From commit `4188409` it is these five:

```text
20261228120000_product_intelligence_foundation
20261229120000_skin_questionnaire_and_profile
20261230120000_skin_routines
20261231120000_personalized_recommendations
20270101120000_skin_intelligence_operations
```

**Stop** when a migration is failed, unknown or has another checksum, or when more are pending than you rehearsed. **Go or no-go by two people.**

## 8. Apply them

The running version works on the new tables, so it can stay on. Do it at a quiet time: changing large tables can hold up writing for seconds.

```bash
mysqldump --defaults-extra-file=$CNF --single-transaction --quick --routines --triggers --events --hex-blob --set-gtid-purged=OFF $DB | gzip > $BACKUP/db-just-before.sql.gz
npx prisma migrate deploy && npx prisma migrate status
```

If it stops halfway, do not repeat it. See [16](#16-going-back).

## 9. Permissions

```bash
cd $NEW && npm run permissions:sync -w @ore-care/backend
```

It adds missing permissions and gives them to nobody. Give them out in the dashboard later, as [decided](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md#4-permissions).

## 10. Start the new version

In this order: API, dashboard, store. The new dashboard needs the new API.

```bash
pm2 stop <api>
pm2 start $NEW/backend/dist/server.js --name <api>-new --cwd $NEW/backend --time --max-memory-restart 1500M --kill-timeout 12000
curl -s -w '\n%{http_code}\n' $API/health/ready
pm2 stop <dashboard>
pm2 start $NEW/node_modules/next/dist/bin/next --name <dashboard>-new --cwd $NEW/frontend -- start --port <dashboard port>
pm2 stop <store>
pm2 start $NEW/node_modules/next/dist/bin/next --name <store>-new --cwd $NEW/customer -- start --port <store port>
pm2 save
```

- **One process each.** Several API processes multiply the request limits. Several processes of one web application can sign customers out, unless the load balancer always sends a customer to the same one.
- `--kill-timeout 12000` gives the API time to finish and to write its counters.
- The old processes stay stopped, not deleted, for going back.
- Apache stays as it is, as long as the ports are the same. If the file has to change: `sudo apachectl configtest`, then `sudo systemctl reload apache2`.

## 11. Health

```bash
pm2 list; pm2 logs <api>-new --lines 100 --nostream | grep -E 'ERROR|WARN|listening'
curl -s $API/health/ready; curl -s $API/features
```

`features` must say `false` twice. **If not, stop and correct the settings.** Watch for ten minutes: no restarts, memory stable.

## 12. API

```bash
for p in /health/ready /features /skin-profile/questionnaire /recommendations/home "/products?limit=5" /skin-profile/concerns; do curl -s -o /dev/null -w "%{http_code} %{time_total}s $p\n" "$API$p"; done
curl -s -o /dev/null -w '%{http_code} routines without sign-in, expect 401\n' $API/routines/current
```

Then, with a **test** customer: Postman folders "0. Start" and "6. Features off". Also sign in, renew the session, and open cart, orders and notifications. Do not place an order unless INBUCO and Logestechs of this server are test systems.

Speed: the [short test](PHASE_06_PERFORMANCE_REPORT.md#short-test-on-the-server).

## 13. Dashboard and store

| Check | Expected |
|---|---|
| Sign in as super administrator, and as a normal one | Both work; the second sees only permitted pages |
| Skin Intelligence → Overview | Both features "off"; real product numbers |
| System health → within 15 minutes | Last calculation successful, no failed task |
| Open a product from INBUCO | Price, stock and name as before; Product Intelligence empty |
| Orders, refunds, returns, shipping settings | As before |
| Store: home, product, search, cart, account, in both languages | Works; general sections; no routine in the menu |
| Pictures of products and reviews | Visible, also a newly uploaded one |

Do not enter or approve real product information as a test.

## 14. Mobile app

| App | Check |
|---|---|
| Today's app | Sign in, skin profile, skin analysis, recommendations, notifications. **It may crash; write down where** |
| Updated app | The table in the [mobile guide, section 7](PHASE_06_MOBILE_INTEGRATION_GUIDE.md#7-how-to-test) |

## 15. Releasing a feature later

**Not part of the first deployment.** Needs the [gates](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md#8-release-gates) and the owner's written approval, for one feature at a time.

1. Trial run in the dashboard: enough approved products for every skin type.
2. On the test server only, set `SKIN_ROUTINE_ENABLED=true` in `backend/.env`, in every API process, and `pm2 restart <api>`.
3. `features` says `true` for this one only. Run Postman folders 0 to 5, then test the store and the app in both languages.
4. Watch for a week: System health, routine analytics, server log, memory.
5. The same with `PERSONALIZED_RECOMMENDATIONS_ENABLED=true`. Repeat the speed test with test customers.
6. Production follows only after its own approval.

**Switching off again:** set it to `false`, restart. Endpoints refuse, reminders and recording stop at once. Nothing is deleted; customers can still delete their data.

## 16. Going back

**An older application does not undo the migrations.** They are two separate steps, and usually only the first is needed.

| Problem | Step |
|---|---|
| A released feature | Switch it off, see 15 |
| An error in the new version | **A. Back to the old application** |
| Data are damaged | **B. Restore the database** |

**A. Application.** The old API runs on the new tables, but not for customers who have already answered the new questionnaire with "not sure", "under 18" or gaps. Run the [counting query](PHASE_06_DATABASE_AND_MIGRATIONS.md#going-back) first. With 0:

```bash
pm2 stop <store>-new <dashboard>-new <api>-new
pm2 start <api> && curl -s -w '\n%{http_code}\n' $API/health/ready && pm2 start <dashboard> <store>
pm2 save
```

With more than 0, a correction of the new version is better. Leave the migrations in place in both cases.

**B. Database.** Everything since the backup is lost: orders, payments, sign-ups. INBUCO and Logestechs keep what they received. Only with the owner's approval.

1. Stop all processes that use the database: `pm2 stop <api>-new`, and check that nothing is connected (`SHOW PROCESSLIST`).
2. Back up the present state as well, for the investigation.
3. Restore into a **new** database, check the counts of step 4, then point `DATABASE_URL` of the matching application at it. Do not overwrite the damaged one.
4. Start the old application. Compare orders since the backup with INBUCO and enter missing ones by hand.

**A migration that stopped halfway:** leave the application stopped, look at the error in `_prisma_migrations.logs`, and restore `db-just-before.sql.gz` as in B. `prisma migrate resolve` only after someone has checked by hand what was applied.

## Watching the system

No message is sent when a background task fails. Until this is decided differently:

| Daily | Where | Act when |
|---|---|---|
| State of tasks | Skin Intelligence → System health | "Failed tasks", "overdue", "calculation failed" or "figures out of date" |
| The same in the log | `pm2 logs <api> --nostream --lines 5000 \| grep 'moved to DEAD'` | Any line |
| Failed tasks in the database | `SELECT type, COUNT(*), MAX(updated_at) FROM background_jobs WHERE status='DEAD' GROUP BY type;` | More than yesterday |
| Memory, restarts | `pm2 list` | Restarts without a deployment |

"Try again" in System health is safe: every task can run twice without doing its work twice. It needs `SKIN_OPERATIONS_MANAGE`.

## Differences for production

Production needs its own approval and rehearsal. In addition: the updated app must already be in use; `NODE_ENV=production` with a real provider for sign-in codes; a longer window; and a decision on the [open legal points](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md#2-legal-decisions).
