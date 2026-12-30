# Phase 02 — Test report

For the technical team. Final results of 29 December 2026, on the uncommitted working tree based on commit `4188409`.

## Results

| Check | Result |
|---|---|
| Backend unit and API tests | 86 files, **2,181 passed** |
| Dashboard tests | 33 files, **267 passed** |
| Storefront tests | 55 files, **631 passed** |
| Real MySQL tests | 4 suites, **88 passed** |
| Browser tests, `qa/e2e` (orders, refunds, notifications, dashboard) | **43 passed** |
| Browser tests, storefront skin pages | **14 passed** (7 on desktop, 7 on mobile) |
| Browser tests, other storefront pages | 38 passed, **4 failed**, 3 did not run; see below |
| TypeScript and ESLint, all three projects | No errors |
| Production builds, all three projects | Passed |
| Prisma: validate, generate, migration status, schema drift | Valid, up to date, no drift |

Before Phase 02 the same three unit suites had 2,133, 250 and 627 tests, all passing.

## Where the tests ran

- A dedicated container, `orecare-qa-phase02`: MySQL 8.0.46, bound to `127.0.0.1:3319`, data in memory only.
- Databases named `qa_…`. The test configuration and the browser tests refuse any other host, port or name.
- Port 3317 belongs to another project. Its guard was removed from the configuration and it was never used.
- INBUCO, Logestechs, OTP and push notifications were in-process stubs. No external provider was called.

## Commands

```text
backend/    npx vitest run --maxWorkers=3
frontend/   npx vitest run --maxWorkers=2
customer/   npx vitest run --maxWorkers=2
each        npx tsc --noEmit ; npx eslint .
backend/    QA_DATABASE_URL=… npx vitest run -c vitest.mysql.config.ts tests/mysql/<suite>.qa.ts
root        QA_DATABASE_URL=… QA_SHOTS=… npx playwright test -c qa/playwright.config.ts
customer/   PLAYWRIGHT_BASE_URL=http://localhost:3103 npx playwright test skin-profile skin-analysis --workers=2
backend/    npx prisma validate | generate | migrate status | migrate diff --exit-code
```

Each MySQL suite and each browser set needs its own freshly migrated database. The storefront set also needs customers `+201000000024` to `27`.

## What was proven

### Real MySQL

| Suite | Passed | Covers |
|---|---|---|
| `skin-profile.qa.ts` | 24 | Everything in the list below |
| `product-intelligence.qa.ts` | 38 | Phase 01, simultaneous edits of shared lists, INBUCO changes that end an approval |
| `order-lifecycle.qa.ts` | 10 | Existing order automation |
| `real-mysql.qa.ts` | 16 | Existing stock, payment and refund concurrency |

- 10 simultaneous first saves, and 10 saves of the same version: exactly one wins.
- 15 rounds of two older apps updating at once: both changes survive.
- 20 rounds of saving during deletion: a complete profile or nothing, never leftovers.
- 15 rounds of saving while the account is being deleted: nothing remains.
- Two customers with identical answers get an identical analysis. Stored invented scores are neither shown nor changed.
- Deleting skin data removes all of it, for that customer only.
- An ingredient switched off later stays a declared allergy.

### Browser

- The complete questionnaire in English and in Arabic, right to left, on desktop and mobile.
- Skipping, reloading, saving, changing one answer, a change made on another device, and deleting.
- The questionnaire in the dashboard: read-only access, draft, preview, publish, two managers, and Arabic.
- A customer's answers: separate permission, and an audit record without answers.

## Problems found by these tests and fixed

| Problem | Fix |
|---|---|
| A new analysis immediately said "your answers have changed" | Compares the time the answers were given, not the profile's last update |
| The confirmation after deleting skin data never appeared | It no longer depends on a panel that leaves the screen |
| A declared allergy could not be saved again after its ingredient was switched off | It stays valid for customers who declared it |
| Home banner: hard-edged photo that covered the button on phones | Banner without a photo |
| Arabic version list mixed the version number into the date | Texts are isolated |

The first two now have automated checks in both the component and the browser tests.

## Older order and refund tests

The specs `01`–`09` first failed: 9 failed and 20 did not run. The cause is not Phase 02, which changed no order or refund code. Commit `4188409` changed the behaviour without updating these tests. They were updated to the behaviour documented in `docs/order-lifecycle/`:

| Documented behaviour | Test now |
|---|---|
| INBUCO's approval moves the order to Preparing by itself | Requires exactly one automatic step, without a customer note, and that repeating the approval changes nothing |
| Returned goods are inspected before a payout | Requires that the payout is refused first, then records the inspection |
| The page is called "After-sales requests"; a second timeline card exists | Looks for the current titles |

Checks on notes, notifications, amounts, permissions and IBAN masking were kept. Notes moved from Preparing to a later step, because no person writes a note there any more.

## Failures that remain

These are outside Phase 02, in the storefront's `customer/e2e`. They did not run before Phase 02 either, so there is no earlier result to compare.

| Test | Failures | Cause |
|---|---|---|
| `account.spec.ts`, delivery addresses | 2 | The test expects a list of cities; the form has had a text field since an earlier commit |
| `notifications.spec.ts`, reading an order update | 1 | Needs a customer with a seeded order, which the QA database does not have |
| `notifications.spec.ts`, guest signs in, mobile | 1 | Intermittent: failed in 3 of 4 runs while waiting for the network to become idle. In four manual sessions the page loaded, nothing stayed open and no request repeated. The exact cause was not found |

## Not tested

- The mobile app: its source is not in this repository.
- `checkout.spec.ts` and `orders.spec.ts` of the storefront, which need seeded orders. The order flows were covered by `qa/e2e`.
- Screen readers. Labels, roles, focus and keyboard use are checked only by automated tests.
- The migration on production-sized data, and any real provider.
- Arabic wording by a native speaker.
