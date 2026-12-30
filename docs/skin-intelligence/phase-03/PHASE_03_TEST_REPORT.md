# Phase 03 — Test report

For the technical team. Final results of 29 December 2026, on the uncommitted working tree based on commit `4188409`.

## Results

| Check | Result | End of Phase 02 |
|---|---|---|
| Backend unit and API tests | 89 files, **2,281 passed** | 2,181 |
| Dashboard tests | 34 files, **275 passed** | 267 |
| Storefront tests | 57 files, **656 passed** | 631 |
| Real MySQL tests | 6 suites, **122 passed** | 88 |
| Browser tests, storefront, desktop and mobile | **77 passed**, 1 skipped, 0 failed | 52 passed, 4 failed, 3 not run |
| Browser tests, `qa/e2e` | **48 passed** | 43 |
| TypeScript and ESLint, all three projects | No errors | |
| Production builds, all three projects | Passed | |
| Prisma: validate, generate, migration status, schema drift | Valid, up to date, no drift | |

The skipped test is "resets a forgotten password" on mobile. The test itself skips it, because it changes the password of the one customer the desktop run uses. It passed on desktop.

## Where the tests ran

- A dedicated container, `orecare-qa-phase03`: MySQL 8, bound to `127.0.0.1:3319`. It was removed afterwards.
- Port 3319 was free before the container was created. Port 3317 belongs to another project and was never used.
- Only databases named `qa_…`. The test configuration refuses any other host, port or name.
- INBUCO, Logestechs, OTP and push notifications were in-process stubs. No external provider was called.
- All products, rules and customers were made up.

## Commands

```text
backend/    npx vitest run --maxWorkers=3
frontend/   npx vitest run --maxWorkers=2
customer/   npx vitest run --maxWorkers=2
each        npx tsc --noEmit ; npx eslint .
backend/    QA_DATABASE_URL=… npx vitest run -c vitest.mysql.config.ts tests/mysql/<suite>.qa.ts
customer/   PLAYWRIGHT_BASE_URL=http://localhost:3103 npx playwright test --workers=3
root        QA_DATABASE_URL=… QA_SHOTS=… npx playwright test -c qa/playwright.config.ts
backend/    npx prisma validate | generate | migrate status | migrate diff --exit-code
```

Each MySQL suite and each browser set needs its own freshly migrated database. The storefront set and `12-skin-routine.spec.ts` need the QA server started with `QA_FIXTURES=storefront`. Run `12` last: it publishes new versions of the routine structure.

## Migrations

| Rehearsal | Result |
|---|---|
| 25 earlier migrations on an empty database, before Phase 03 added one | Passed |
| From 24 to 26 with existing data, 91 tables compared | Only the permission tables changed, as Phase 02 intends |
| From 25 to 26 with existing routine rows | Rows unchanged |
| All 26 on an empty database | Passed, no drift |

## What was proven

### Real MySQL

| Suite | Passed |
|---|---|
| `skin-routine.qa.ts` | 32 |
| `product-intelligence.qa.ts` | 38 |
| `skin-profile.qa.ts` | 24 |
| `order-lifecycle.qa.ts` and `real-mysql.qa.ts` | 26 |
| `auth-otp.qa.ts` | 2 |

**Choice of products**

- The same answers give the same routine, and no score is returned.
- A declared allergen is left out even when the customer owns the product.
- An allergy that is "not sure" stops the choice, saves nothing and keeps the earlier routine.
- The budget is never exceeded, and a step it has no room for is explained.
- General care contains only products confirmed for it.

**Things happening at the same moment**

- 10 new routines at once: exactly one is active, and the history has no gaps.
- 10 requests with one idempotency key: one routine.
- 15 rounds of saving answers while a routine is made: it always belongs to the answers it names.
- 15 rounds of deleting skin data or the account while a routine is made: nothing remains.
- 10 rounds of withdrawing a product's approval: the routine is never shown as current.
- 10 rounds of two swaps at once: one happens, the other is told to reload.
- Two workers running the reminder job: one notification a day.

**Access**

- Other customers' routines are not found on any path, and every path requires a signed-in customer.
- A trial run in the dashboard stores nothing. Publishing needs the permission.

### Browser

- Make, change, schedule, buy and delete a routine, on desktop and mobile.
- Limited days, and Arabic from right to left.
- A guest signs in and comes back. A failed page offers another try.
- Dashboard: read-only access, trial run, publishing, two managers, Arabic on a small screen, and the general-care field.

## Problems found and fixed

### In existing code

| Problem | Found by | Test that covers it now |
|---|---|---|
| A late session answer signed out a customer who had just signed in | Studying the intermittent notification test | `api.test.ts`, 3 cases |
| Sign-up codes requested at the same moment ended in a server error | Browser tests running in parallel | `auth-otp.qa.ts` |
| Two first cart requests at once: one failed with 409 | Routine tests on MySQL | `skin-routine.qa.ts`, "two first taps" |

Each of these tests was also run without its fix, and failed.

### In outdated tests

| Test | Old expectation | Documented behaviour it now checks |
|---|---|---|
| `account.spec.ts`, `checkout.spec.ts` | Lists of cities and areas | Typed city and area, and the required short address (SPL) |
| `orders.spec.ts` | Approval in INBUCO stops at "Confirmed" | It continues to "Preparing" |
| `orders.spec.ts` | No cancelling after approval | Allowed until the order leaves the store |
| `orders.spec.ts` | One rating for the order | One rating for each product |
| Several | Wait until the network is silent | Wait for what the customer sees |

No fixed delays or additional retries were added. The two notification specs were repeated 10 times on each browser: 40 of 40 passed.

## Failures that remain

None.

## Not tested

- The mobile app: its source is not in this repository.
- Real product data: none has been approved, so how many customers would get a complete routine is unknown.
- Whether the scoring weights lead to good suggestions.
- Reminders on a real phone.
- Screen readers. Labels, roles and focus are checked only by automated tests.
- The migration on production-sized data, and any real provider.
- Arabic wording by a native speaker.
