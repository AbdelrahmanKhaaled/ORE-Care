# Phase 05 — Test and performance report

For the technical team. Final results of 30 December 2026, on the uncommitted working tree based on commit `4188409`.

## Results

| Check | Result | Before Phase 05 |
|---|---|---|
| Backend unit and API tests | 94 files, **2,366 passed** | 2,339 |
| Dashboard tests | 38 files, **330 passed** | 286 |
| Storefront tests | 59 files, **693 passed** | 677 |
| Real MySQL tests | 8 suites, **176 passed** | 148 in 7 suites |
| Browser tests, storefront, desktop and mobile | **90 passed**, 0 failed | 88 |
| Browser tests, dashboard and orders (`qa/e2e`) | **60 passed**, 0 failed | 53 |
| TypeScript, all three projects | No errors | |
| ESLint, all three projects | No errors, 2 warnings | |
| Production builds, all three projects | Passed | |
| Prisma: validate, generate, migration status, schema drift | Valid, up to date, no drift | |

All results come from the final code.

- **Skipped:** of the 90 storefront tests, 88 ran with both features on and 2 with both off. Each run leaves out the tests that belong to the other state, so none remains unchecked.
- **Warnings:** the same unused variable in one test file of the dashboard and one of the storefront.

## Where the tests ran

- **Database:** an own MySQL 8.0.30 process with its own empty data folder, only on `127.0.0.1:3319`. Before the interruption it was MySQL 8.0.46 in a container. Port 3317 belongs to another project and was never used, nor was the owner's own MySQL.
- **Only databases named `qa_…`.** The test configuration refuses any other host, port or name.
- **An exact copy of the working tree on the faster disk.** From the project's own disk, test processes took too long to start. After each change the sources were copied again.
- **Providers:** INBUCO, Logestechs, OTP and push notifications were stubs inside the process. No external provider was called.
- **Data:** all products, orders and customers were made up.

## Commands

```text
backend/    npx vitest run --maxWorkers=2 --shard=1/2   (and 2/2)
frontend/   npx vitest run --maxWorkers=2
customer/   npx vitest run --maxWorkers=2
each        npx tsc --noEmit ; npx eslint . ; npm run build
backend/    QA_DATABASE_URL=… npx vitest run -c vitest.mysql.config.ts tests/mysql/<suite>.qa.ts
customer/   PLAYWRIGHT_BASE_URL=http://localhost:3103 npx playwright test --workers=2
customer/   E2E_FEATURES=off npx playwright test e2e/recommendations.spec.ts     (API started with QA_FEATURES=off)
root        QA_DATABASE_URL=… npx playwright test -c qa/playwright.config.ts <specs>
backend/    npx prisma validate | generate | migrate status | migrate diff --exit-code
backend/    QA_DATABASE_URL=…/qa_perf node --expose-gc --import tsx tests/mysql/recommendations.perf.ts
```

Each MySQL suite and each browser set needs its own freshly migrated database. The storefront set and the specs `12` to `14` need the QA server started with `QA_FIXTURES=storefront`. Wait for its line `QA API on …`: the server answers before its test data is complete.

## What was proven

### Real MySQL

| Suite | Passed |
|---|---|
| `skin-intelligence.qa.ts` (new) | 20 |
| `recommendations.qa.ts` | 26 |
| `skin-routine.qa.ts` | 40 |
| `product-intelligence.qa.ts` | 38 |
| `skin-profile.qa.ts` | 24 |
| `real-mysql.qa.ts` | 16 |
| `order-lifecycle.qa.ts` | 10 |
| `auth-otp.qa.ts` | 2 |

### By area

| Area | Shown |
|---|---|
| Session renewal | Pages left during a renewal keep the customer signed in; a sign-out wins over a renewal; a stolen token still ends all sessions |
| Age and permission | No linked activity for customers under 18, of unknown age, without permission or with an older notice; a changed age deletes the activity |
| Background calculation | Runs once although started twice, is taken over after a crash, and gives the same result when repeated |
| Overview and lists | Each number opens a list with exactly that many products |
| Analytics | Periods in UTC, empty instead of zero before recording began, small groups hidden, returns taken into account |
| Settings | Of two saves at once one wins; limits checked; change in the history |
| Permissions | Each page and endpoint refuses staff without the right; the new rights were given to nobody |
| Files | Protected against formulas in cells, limited in size, recorded in the audit log, without customer data |
| Arabic and small screens | Every page right to left, without sideways scrolling at 390 pixels |
| Regression | Orders, pickup, refunds, payouts, addresses, notifications, checkout, sign-in, product data, questionnaire, routines, recommendations, dark mode |

## Failures during the work

| Failure | Cause | Result |
|---|---|---|
| A customer who agreed, but whose age is unknown, was told that suggestions are off | Defect in new code, found by a browser test | Fixed, with a database test |
| The calculation took 9 s or 39 s with the same data | Defect in new code: MySQL chose between two ways to look up clicks, depending on its last statistics | The lookup is fixed. Seven runs with new statistics: 5 to 9 s, same rows |
| Approving a rule that concerns 12,000 products failed after 20 s | Existing code of Phase 01, one statement with 12,000 values | Works in groups: 5 s instead of 36 s, with a test |
| The dashboard pages crashed after a change of the page row | Defect made and fixed on 30 December: Chrome 153 returns a value from scrolling that React took for a function | Fixed, with a test |
| The tab of the open page was hidden on narrow screens | New code, seen in the pictures | It scrolls into view |
| Two dashboard tests looked for tabs that are now pages | The pages were moved on purpose | Tests follow the new pages |
| A dashboard test expected the old page title | Renamed on purpose | Test corrected |
| The delivery test found a note twice | The page shows it in two cards that load separately. The test passed only when it was fast enough | It now looks for the exact text |
| Three older backend tests ended with an unhandled error | A new query ran after the test's stand-in database had already refused another | Order of the queries changed |
| 32 storefront tests failed in one run | The run was started while the test data was still being created | Repeated correctly, all passed |
| Two storefront tests ran out of time once | The computer paused for several seconds | Passed in every later run |

No failure remains, no check was removed, and none was made easier to pass.

## Performance

Measured on a developer computer with one Node process and MySQL 8.0.30 on the same machine. **Use the numbers for comparison, not as a promise for production.**

- **Data:** 20,000 products, 12,000 of them approved face care; 20,000 customers; 100,000 orders with 300,000 lines; 500,000 events.
- **Before and after** ran on the same database, one after the other. "Before" is the final code with the four files responsible for speed taken back to their earlier state.
- The requests were measured three times with the new code and differed by about 10 %. The last run, with the final code, is shown.

### Requests

| Request | Before, median | After, median | After, 95 % below | Queries before → after |
|---|---|---|---|---|
| Home, guest | 14 ms | **9 ms** | 12 ms | 25 → 11 |
| Home, customer with little activity | 184 ms | **71 ms** | 89 ms | 60 → 34 |
| Home, profile and more than 600 activities | 478 ms | **281 ms** | 314 ms | 92 → 66 |
| Product page, guest | 123 ms | **69 ms** | 81 ms | 47 → 26 |
| Product page, customer with profile and activity | 263 ms | **112 ms** | 123 ms | 92 → 59 |
| Older `GET /recommendations` | 3,001 ms | **1,862 ms** | 2,078 ms | 37 → 32 |
| Making a routine | 681 ms | **128 ms** | 145 ms | 96 → 86 |
| Current routine | 14 ms | 12 ms | 16 ms | 52 → 47 |
| 20 new views in one request | 10 ms | 10 ms | 14 ms | 10 → 10 |
| Best sellers | 57 ms | 53 ms | 60 ms | 7 → 7 |

### Many at the same time

| | Before, median | After, median | After, 95 % below | Per second, before → after |
|---|---|---|---|---|
| 10 customers, home | 1,739 ms | **925 ms** | 1,048 ms | 5.7 → 10.6 |
| 10 customers, home, while 4 administrators use the dashboard | – | 1,109 ms | 1,221 ms | 8.8 |
| 20 customers, events | 143 ms | 132 ms | 210 ms | 136 → 145 |

### Background calculation

| | Before | After |
|---|---|---|
| First run | 27.9 s | **9.3 s** |
| Repeated run | 26.5 s | **5.9 s** |
| Additional memory of the first run, whole process | 504 MB | **292 MB** |
| Additional JavaScript memory of the first run | 507 MB | **258 MB** |
| Highest memory of the whole process | 782 MB | **525 MB** |
| Result | 19,932 products, 13,316 pairs, 98,008 rows | The same numbers |

- "Additional" is the highest value during the run minus the value just before it. The process itself needs about 215 to 280 MB.
- The new run also calculates the totals per section for the dashboard, which did not exist before.
- An earlier version of the new code sometimes took up to 39 s. The reason and the correction are in the table of failures.

### Dashboard

New pages, so there is no earlier value.

| Page | Median | 95 % below | Queries |
|---|---|---|---|
| Overview | 136 ms | 166 ms | 7 |
| Recommendation analytics, 30 days | 89 ms | 105 ms | 13 |
| Recommendation analytics, 366 days | 85 ms | 96 ms | 13 |
| Products of the sections, 366 days | 266 ms | 289 ms | 3 |
| Routine analytics, 366 days | 6 ms | 8 ms | 8 |
| Questionnaire analytics, 366 days | 4 ms | 5 ms | 7 |
| System health | 7 ms | 9 ms | 10 |
| Approval center, first page | 169 ms | 217 ms | 8 |
| File with up to 10,000 products | 1,729 ms | 1,831 ms | 120 |

Only about 40 routines and 60 questionnaires existed in this data, so the two fast analytics pages say little about large numbers.

### What it costs

- Reading everything about the compared products in one query makes that query longer and harder to read. The decision logic behind it is unchanged.
- The lookup of clicks names its index. Renaming that index means changing the query too.
- A shared change that concerns thousands of products uses more, smaller statements in the same transaction.

### Limits

- **Many active customers at once remain the weak point:** about 11 home pages per second from one process. The page itself does not wait for the sections. If more is needed: more processes, fewer products compared (setting), or a short cache for each customer.
- **The older `GET /recommendations` is slow with this many approved products.** On MySQL 8.0.46 it took 442 ms before this phase, on 8.0.30 it takes about 1.9 s. MySQL 8.0.30 is slow with statements of thousands of values. Check the version on the server and measure there.
- Earlier reports used MySQL 8.0.46, so their numbers cannot be compared directly with these.

## Not tested

- The mobile app; its source is not here.
- Real product data, a copy of production and production hardware.
- Real providers.
- Several web servers at the same time.
- Whether the suggestions are useful to customers.
