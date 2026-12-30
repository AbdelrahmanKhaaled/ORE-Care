# Phase 06 — Final QA report

For the project owner and the technical team. State of 30 December 2026.

**All required tests pass on the final code. Four checks are blocked, because they need things that are not here.**

All tests ran on a developer computer with invented products and customers. INBUCO, Logestechs, WhatsApp and Firebase were replaced by stand-ins; no real provider was contacted.

## Results

| Check | Phase 05 | Now | Result |
|---|---|---|---|
| Backend tests | 2,366 | **2,368** in 94 files | PASS |
| Dashboard tests | 330 | **333** in 38 files | PASS |
| Storefront tests | 693 | **696** in 59 files | PASS |
| Tests on a real MySQL database | 176 | **207** in 9 files | PASS |
| Browser tests: dashboard, orders, INBUCO | 60 | **67** | PASS |
| Browser tests: storefront, computer and phone | 90 | **90** | PASS |
| Postman collection for the app | – | **78** requests, 193 checks. The file has 74; the four of folder 0 ran twice, with the features on and off | PASS |
| Dart examples for the app, against a live test server | – | **26** checks | PASS |
| TypeScript, three applications | Pass | No error | PASS |
| Lint, three applications | 2 warnings | **No error, no warning** | PASS |
| Production builds, three applications | Pass | Pass | PASS |
| Prisma: schema, client, difference from the database | Pass | Valid, generated, no difference | PASS |
| Migrations: empty, upgrade with data, repeated | Pass | Pass, see [database](PHASE_06_DATABASE_AND_MIGRATIONS.md) | PASS |
| `git diff --check` | – | 9 lines in three API documents end with two spaces, a line break in Markdown that was there before | PASS |
| Performance | Measured | 0 errors, 0 requests above 5 s | PASS |

**Failed: none. Left out: none.** The storefront has 90 different browser tests. 88 ran with both features on. 82 were started with both off: 74 passed, among them the two that need this state, and 8 for released features were passed over there because they had already run.

### MySQL tests by file

| File | Tests |
|---|---|
| Skin routine | 46 |
| Product intelligence and approval | 38 |
| Recommendations | 27 |
| Skin profile, privacy, deletion | 24 |
| Dashboard, analytics, tasks, permissions | 20 |
| Mobile contract and switches | 20 |
| Existing: orders, payments, stock | 16 |
| Existing: order steps and after-sales | 10 |
| Sign-in and renewal | 6 |

### Blocked

| Check | Needs |
|---|---|
| **The Flutter app**: does today's version crash, and does the new one work | The source, or its developer |
| **Rehearsal on a copy of production** | A recent, authorised copy without personal data |
| **Speed and memory on the real server** | Access by the owner |
| **Real products** | Approved product information |

## Skin routine

| Area | Verified |
|---|---|
| Questionnaire | Both languages; a new version while a customer answers; required, optional and "not sure"; two devices at once |
| Permission and age | Accepting, withdrawing, a new notice; under 18; age from the account |
| Making a routine | Morning and evening, order of steps, frequency, budget, products already owned; the same answers give the same routine; 10 taps at once give one routine; 20 customers at once |
| Safety | A declared allergen is never chosen, not even when the customer owns it. An unknown value counts as unsuitable. Products without an approved rule for being used together are never combined |
| Changes later | Not on sale, sold out, approval withdrawn, ingredients or rule changed, answers changed: the routine says so. Instructions that were withdrawn are not shown |
| Swapping, history, using again, deleting | Including two devices at the same moment |
| Reminders | Time zone, one a day, two workers, late, withdrawn at the moment of sending, over months |
| Cart | Every product once, only required ones, buying again, sold out, repeated |
| Too few products | Says "no checked product fits yet" and saves nothing |
| No score, diagnosis or AI | Strict schemas refuse any unknown field, and tests look for these words |

## Recommendations

| Customer | Verified |
|---|---|
| Guest, new, older form, refused, withdrawn | General lists only; no activity stored |
| Adult who agreed | Personal lists with reasons; learns from views, wishlist, cart, purchases and ratings, with older activity counting less |
| Allergy | Products containing it disappear from every section |
| Under 18, unknown age | Nothing personal in any list, old or new |
| Another customer | Never sees these lists |

- **All ten sections,** plus "Best sellers", "New" and "Featured" as honest substitutes under their own names.
- **Weights** 35, 25, 20, 10, 10 unchanged. The owner's priority can move a suitable product, but never make an unsuitable one appear.
- **Purchases, cart, wishlist and ratings** come from the server only. An app that tries to report them is refused.
- **Too little data:** the section is hidden.
- **Repeated reports, clearing the history, "Not interested", automatic deletion** (off by default) work as described.

## Dashboard

- **The complete work** in 18 steps in a real browser: a product arrives from INBUCO, an editor describes and submits it, a reviewer approves it, routine and suggestions choose it in the trial run, reports, file and history show it, an edit and a new barcode each end the approval, and it is approved again.
- **All eleven pages** for four kinds of administrators, on 1440 and 390 pixels, with loading, error and "try again". Ten pages in Arabic from right to left; "Change history" is in English only.
- **Without permission** both the page and the direct request are refused.
- **Two administrators at once:** one wins, the other is told.
- **Files for Excel:** a product name that looks like a formula is made harmless.

## Shop and INBUCO

| Area | Result |
|---|---|
| Orders from cart to delivery and pickup, cancellation, refund, return, notes, notifications | Unchanged; covered by the existing browser tests and 26 MySQL tests |
| INBUCO: price, name, picture, stock, visibility | Reach the shop and saved routines at once. **Product information in the dashboard is never overwritten** |
| INBUCO: number, barcode or brand changes | The approval ends, once |
| Older app and web version | The previous backend also ran on the new database, with all its own tests |

## Switches

| Routine | Recommendations | Verified |
|---|---|---|
| Off | Off | Routine 403, general sections, no reminder, no activity. Questionnaire, privacy, deletion and the whole dashboard work |
| On | Off | Routine works, sections general |
| Off | On | Personal sections without routine products, routine 403 |
| On | On | Everything |

## Failures during the work

| Failure | Cause | Now |
|---|---|---|
| 2 of 50 first routines refused at 25 at once | Defect in our code | Corrected, see [implementation](PHASE_06_IMPLEMENTATION_REPORT.md#defects-found-and-corrected) no. 4 |
| Recommendation analytics too wide on a phone | Defect in our code | Corrected, no. 5 |
| Storefront order and cart tests failed now and then on the database in Docker | The virtual machine of Docker stood still for seconds while other projects used the computer: a trivial query took 5.2 s, while waiting for rows never took more than 0.4 s. Orders then ran into the existing limit of 5 seconds and were undone completely | The same tests on a MySQL outside Docker: 88 of 88 passed, no error on the server. No code was changed |
| The first order test once waited 30 s for the sign-in page | The computer stood still again; the page itself opened in half a second afterwards | Repeated on a fresh database: passed |
| The new permission test failed once | **Mistake in the test:** it expected that an approver may not open "Routines" and looked for a loose word | It now checks the exact message and the right pages. This also made it stricter |
| Mobile contract tests failed at first | Wrong expectations in the new tests: phone prefix, a field in error answers, the cart of an outdated routine | Corrected to what the API does, and documented |

No test was removed or made easier to pass.

## Not covered

- Real devices and browsers other than Chromium.
- Several web server processes at the same time.
- Whether the Arabic wording is good, and whether suggestions are useful to customers.
- Operation over days or weeks.
