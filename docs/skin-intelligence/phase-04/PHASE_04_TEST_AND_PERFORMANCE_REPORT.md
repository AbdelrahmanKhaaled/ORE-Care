# Phase 04 — Test and performance report

For the technical team. Final results of 29 December 2026, on the uncommitted working tree based on commit `4188409`.

## Results

| Check | Result | Before Phase 04 |
|---|---|---|
| Backend unit and API tests | 90 files, **2,339 passed** | 2,281 |
| Dashboard tests | 35 files, **286 passed** | 275 |
| Storefront tests | 58 files, **677 passed** | 656 |
| Real MySQL tests | 7 suites, **148 passed** | 122 in 6 suites |
| Browser tests, storefront, desktop and mobile | **88 passed**, 0 failed | 77 passed, 1 skipped |
| Browser tests, `qa/e2e` | **53 passed**, 0 failed | 48 |
| TypeScript and ESLint, all three projects | No errors | |
| Production builds, all three projects | Passed | |
| Prisma: validate, generate, migration status, schema drift | Valid, up to date, no drift | |

"Before" are the results at the end of Phase 03. Of the 88 storefront browser tests, 86 ran with both features on and 2 with both off. Each run leaves out the tests of the other state, so none remains unchecked.

**The test skipped in Phase 03** ("resets a forgotten password" on mobile) shared one customer with the desktop run. It now has its own and passes.

## Where the tests ran

- Own container `orecare-qa-phase04`: MySQL 8.0.46, only on `127.0.0.1:3319`, labelled as belonging to this work, removed afterwards. Port 3317 belongs to another project and was never used.
- Only databases named `qa_…`. The test configuration refuses any other host, port or name.
- INBUCO, Logestechs, OTP and push notifications were in-process stubs. No external provider was called.
- All products, orders and customers were made up.

## Commands

```text
backend/    npx vitest run --maxWorkers=3 --shard=1/2   (and 2/2)
frontend/   npx vitest run --maxWorkers=3
customer/   npx vitest run --maxWorkers=2
each        npx tsc --noEmit ; npx eslint . ; npm run build
backend/    QA_DATABASE_URL=… npx vitest run -c vitest.mysql.config.ts tests/mysql/<suite>.qa.ts
customer/   PLAYWRIGHT_BASE_URL=http://localhost:3103 npx playwright test --workers=3
customer/   E2E_FEATURES=off npx playwright test e2e/recommendations.spec.ts     (API started with QA_FEATURES=off)
root        QA_DATABASE_URL=… npx playwright test -c qa/playwright.config.ts <specs>
backend/    npx prisma validate | generate | migrate status | migrate diff --exit-code
```

Each MySQL suite and each browser set needs its own freshly migrated database. The storefront set and the specs `12` and `13` need the QA server started with `QA_FIXTURES=storefront`.

## What was proven

### Real MySQL

| Suite | Passed |
|---|---|
| `recommendations.qa.ts` (new) | 22 |
| `skin-routine.qa.ts` | 36 |
| `product-intelligence.qa.ts` | 38 |
| `skin-profile.qa.ts` | 24 |
| `real-mysql.qa.ts` | 16 |
| `order-lifecycle.qa.ts` | 10 |
| `auth-otp.qa.ts` | 2 |

| Area | Shown |
|---|---|
| Purchases | Only completed and kept units count. Cancelled, refunded, returned and exchanged ones do not. A repeated refresh changes nothing |
| Events | One visit is stored once, however often it is sent. Nothing for guests or without permission. Purchases, private fields and foreign contexts are refused. Limit per minute |
| Personal checks | Allergies, unknown ingredients, sensitivity, skin type, age, missing approval; every combination of answers gets a valid reply |
| Separation | Customers see only their own lists |
| Privacy | Withdrawal, deleted history, deleted skin data and deleted account remove events. Nothing is written afterwards, in 20 trials at the same moment |
| Release switches | While off, nothing personal is given or recorded; general sections and deletion work |
| Settings | Of two saves at once one wins; permissions; audit log |
| Routine closure | Required products, buying again, reminder against deletion at the same moment (15 trials), switch, coverage |

### Browser

| Set | Shown |
|---|---|
| `recommendations.spec.ts` | Guest; permission, suggestions, "Not interested" and undo, history, withdrawal; allergy; Arabic, right to left; features off. Desktop and mobile |
| `routine.spec.ts` | Making, changing, buying one and the rest, reminders, deleting; Arabic |
| `13-recommendations.spec.ts` | Settings, trial run, two administrators at once, permissions, Arabic and small screen, coverage |
| All earlier sets | Orders, pickup, refunds, payouts, addresses, notifications, checkout, sign-in, product data, questionnaire, dark mode |

## Failures during the work

| Failure | Cause | Result |
|---|---|---|
| Error for a customer with a skin type but no concern or goal | Defect in new code, found by the browser test | Fixed, with a test over every combination |
| "Bought together" took more than two minutes | Defect in new code, found by the speed measurement | Rewritten: about 12 s |
| Two older MySQL tests expected the loose rule of `GET /recommendations` | The rule was made stricter on purpose | Tests follow the new rule |
| New browser tests failed at first | Test data: no skin type, a value equal to the default, a permission left from an earlier run | Tests corrected; the application was not changed for them |
| Speed test of the routine engine stopped after 5 s in some full runs; 1.7 s alone | The runner's limit was below the test's own limit of 20 s | The runner waits 30 s. The test's own limit is unchanged |
| One backend file failed once with "malloc failure" | The computer ran out of memory with too many programs open | Passed alone and in the full runs afterwards |

No failure remains, and no expectation was removed.

## Performance

Measured with `tests/mysql/recommendations.perf.ts` on a developer computer: one Node process, MySQL in a container. Use the numbers for comparison, not as a promise for production.

**Data:** 20,000 products, 12,000 of them approved face care; 20,000 customers; 100,000 orders with 300,000 lines; 504,840 events.

| Request | Median | 95 % below | Slowest | Queries |
|---|---|---|---|---|
| Home, guest | 19 ms | 22 ms | 24 ms | 25 |
| Home, customer with little activity | 133 ms | 152 ms | 158 ms | 67 |
| Home, profile and more than 600 activities | 336 ms | 501 ms | 895 ms | 109 |
| Product page, guest | 98 ms | 110 ms | 115 ms | 49 |
| Product page, customer with profile and activity | 192 ms | 218 ms | 254 ms | 100 |
| Older `GET /recommendations` | 418 ms | 580 ms | 1,196 ms | 46 |
| 20 new views in one request | 15 ms | 20 ms | 21 ms | 6 |
| The same 20 again | 15 ms | 25 ms | 26 ms | 6 |
| Making a routine | 372 ms | 404 ms | 404 ms | 113 |
| Current routine | 36 ms | 45 ms | 52 ms | 61 |

| At the same time | Median | 95 % below | Per second |
|---|---|---|---|
| 10 customers, home | 1,416 ms | 1,741 ms | 6.7 |
| 20 customers, events | 139 ms | 357 ms | 124.8 |

| Refresh | |
|---|---|
| Whole run | 26 to 30 s |
| Sales counter, popularity | About 1.5 s each |
| Bought together, usage | About 12 s each |
| Memory of the process | Up to 529 MB heap, 1,033 MB in total |
| Result | 19,932 products with totals, 13,316 pairs, 98,008 usage rows |

- The number of queries is fixed by the sections and limits. It does not grow with the catalogue.
- One index was improved during the work. Before it, the guest's home page took 154 ms and the active customer's 426 ms.
- **The weak point is many active customers at once** in one process. The page itself does not wait for the sections. If needed: more processes, fewer products compared (setting), or a short cache for each customer.

## Not tested

- The mobile app; its source is not here.
- Real product data, a copy of production and production hardware.
- Real providers.
- Whether the suggestions are useful to customers.
