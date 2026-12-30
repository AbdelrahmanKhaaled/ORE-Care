# Phase 01: Test Report

For developers and QA. All results are from 28 December 2026, on the uncommitted Phase 01 working tree on top of `4188409`.

## Results

| Check | Command | Before Phase 01 | After Phase 01 |
|---|---|---|---|
| Backend tests | `npx vitest run --maxWorkers=3` in `backend/` | 82 files, 1,959 tests | **84 files, 2,133 tests, all pass** |
| Dashboard tests | `npx vitest run --maxWorkers=2` in `frontend/` | 26 files, 188 tests | **30 files, 250 tests, all pass** |
| Storefront tests | `npx vitest run --maxWorkers=2` in `customer/` | 55 files, 626 tests | **55 files, 627 tests, all pass** |
| New suite on real MySQL | `npx vitest run -c vitest.mysql.config.ts tests/mysql/product-intelligence.qa.ts` | none | **35 tests, all pass** |
| Existing suites on real MySQL | same command with `order-lifecycle.qa.ts real-mysql.qa.ts` | not run | **26 tests, all pass** |
| Dashboard in a browser | `npx playwright test -c qa/playwright.config.ts qa/e2e/10-product-intelligence.spec.ts` | none | **8 tests, all pass** |
| Storefront in a browser | `npx playwright test e2e/skin-analysis.spec.ts` in `customer/` | not run | **4 tests, all pass** (2 desktop, 2 mobile) |
| Types | `npx tsc --noEmit`, all three apps | no errors | no errors |
| Lint | `npx eslint .`, all three apps | no errors | no errors |
| Production builds | `npm run build` in `backend/`, `npx next build` in `frontend/` and `customer/` | not run | all three succeed |
| Prisma | `prisma validate`, `prisma generate`, `migrate status`, `migrate diff` | | valid, no pending migrations, no differences |

The browser tests used production builds, the real API and a real MySQL 8.0 database. ERP, shipping, OTP and push notifications were replaced by local stand-ins. No external provider was called.

## What is covered

| Requirement | Proof |
|---|---|
| Skin analysis no longer changes recommendations | Backend tests; the MySQL suite compares the ranking with and without analyses |
| Older concern ids still work | MySQL suite: accepted, stored as sent, shown once as the merged option |
| Completeness alone does not make a product eligible | MySQL suite, browser p2 and p3 |
| Only the approval permission can approve | Backend tests, browser p2 (the API returns 403, and the button is hidden) |
| A safety change withdraws the approval; other changes do not | MySQL suite, browser p4 |
| Approving while someone edits cannot approve outdated data | MySQL suite: 15 timed trials |
| Two admins cannot overwrite each other | MySQL suite: 10 simultaneous saves, exactly one succeeds; browser p5 |
| A synchronisation never changes intelligence | MySQL suite: repeated synchronisations after approval |
| Blocked products cannot be linked as complementary | MySQL suite, browser p7 |
| Templates and bulk edits never approve, and show a preview first | MySQL suite, browser p6 |
| Public responses contain no review data | MySQL suite, browser p8 |
| Arabic, right-to-left | Component tests, browser p4 and p6, screenshots reviewed |

## Problems found while testing

- **Rule dialog.** An approved, locked rule still showed a Save button. Fixed.
- **Rule wording.** A skin-type rule read "for Oily Skin skin". Fixed in both languages.
- **Browser tests.** Several first attempts failed because my test selectors were ambiguous or read data before a save finished. The tests were corrected; the application was not changed for them.
- **Memory.** One MySQL run and one dashboard run ended before any test started, because the computer ran out of memory while a build was running. Both passed when repeated.
- **Lint.** Three errors in a new test file. Fixed.
- **Storefront build.** It stops on purpose when `NEXT_PUBLIC_API_URL` is not set, and this checkout has no storefront `.env` file. It succeeds once the address is set. This was already the case before Phase 01.

## Not tested

- **The other browser suites:** `qa/e2e/01` to `09` (orders, refunds, notifications, dark mode) and the other storefront specs. Phase 01 did not change those features. `07` and `08` connect directly to port 3317, which now belongs to another project's database on this computer, so they must not be run here.
- **The mobile app.** It is not in this repository. The API contract is unchanged, but the app itself was not checked.
- **Staging, production and the real INBUCO service.**
- **Large catalogues.** No load test was done. The local catalogue has 107 products.
- **Screen readers.** Labels and roles are covered by tests; no one listened to the screens with a screen reader.

## Running the MySQL and browser tests again

1. Start an empty MySQL 8.0 container on `127.0.0.1:3319` with a database whose name starts with `qa_`. The tests refuse anything else.
2. Run `npx prisma migrate deploy` with `DATABASE_URL` pointing at it.
3. For the MySQL suite, set `QA_DATABASE_URL` and run the command in the table.
4. For the browser suite, use a second, empty database. Start `node --import tsx tests/mysql/qa-server.ts` in `backend/`, build the dashboard with `NEXT_PUBLIC_API_URL=http://localhost:4002/api/v1`, and serve it on port 3102.
5. The storefront spec needs the storefront on port 3103 and customers with the phone numbers named in the spec.
