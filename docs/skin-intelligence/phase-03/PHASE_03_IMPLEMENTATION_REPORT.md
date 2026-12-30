# Phase 03 — Implementation report

For the project owner's technical team. State of 29 December 2026: branch `main`, based on commit `4188409`, nothing committed.

**Implementation: GO. Release to customers: NO-GO** until the [release conditions](#release-conditions) are met.

> **The brief was incomplete.** The text received ends in the middle of the section on scheduling. Scheduling details, reminders, cart, screens, tests and documents follow the brief's list of parts and the form of Phase 02. Where the text was missing, the cautious choice was made and is marked **(assumed)** below. Please compare it with the full brief.

## Phase 02 closure

| Item | Result |
|---|---|
| A1 Database | All 25 migrations rehearsed on a new container on port 3319 before Phase 03 added one. Port 3317 was never used. The development database was not changed |
| A2 Browser tests | All four failures solved; see below |
| A3 Mobile app | Exact changes and order of release are documented. No new API version; [reasons](PHASE_03_API_CONTRACTS.md#why-no-new-api-version-was-added) |
| A4 Privacy and allergies | Kept and extended to routines. The gaps of the older suggestions are listed [below](#recommendations-what-phase-04-must-fix) |
| A5 Release conditions | All still open; see [below](#release-conditions) |

### The four browser failures

| Test | Cause | What was done |
|---|---|---|
| Delivery addresses, desktop and mobile | The test was outdated. City and area are typed on purpose since commit `6abbf6a`, in the form and the API; the short address (SPL) is required for INBUCO | Test follows the form. The address rules were not changed |
| Order notification | No customer with an order in the test data | Test data now places a real order through the API, which makes the notification |
| Guest signs in, mobile, intermittent | The test waited until the network was silent, which background requests can prevent | Waits for what the customer sees. 10 of 10 runs passed on each browser |

`checkout.spec.ts` and `orders.spec.ts` ran for the first time. Two expectations were older than commit `4188409` and now follow `docs/order-lifecycle/`: INBUCO's approval starts the preparation, and a customer may cancel until the order leaves the store.

### Defects found on the way and fixed

| Defect | Effect | Fix |
|---|---|---|
| A late answer to "is there a session?" ended a session that had just started | On a slow connection a customer could be signed out right after signing in | The late answer is ignored |
| Two customers asking for a sign-up code at the same moment blocked each other in the database | One of them got a server error | The transaction locks only the customer's own rows |
| Two first cart requests at the same moment | One failed with 409 | The second one uses the cart the first created |

Each fix has an automated test that failed before it. It could not be shown that the first defect caused the intermittent failure.

## What was built

### Backend

| Module | New or changed |
|---|---|
| `skin-routine/` | Structure versions, engine, planner, validity check, routines, swaps, schedule, reminders, cart, trial run |
| `product-intelligence/` | Safety field `generalCare`, and loading of approved data for the engine |
| `skin-profile/` | Reading the profile inside a transaction; deletion includes routines |
| `cart/` | Adding several products once, and the fix above |
| `jobs/`, `notifications/` | One new job type and two reminder texts |
| `auth/` | Only the fix above |

It reuses the existing routine tables, permissions, audit log, job queue, notifications, idempotency and customer lock. No dependency, provider or infrastructure was added.

### Dashboard and storefront

- **Dashboard:** a Skin routine tab with structure, trial run and versions, and the field "Gentle general care" on products.
- **Storefront:** `/account/routine` in English and Arabic, with links from the menu, footer, account, skin profile and notifications.

Details: [engine specification](PHASE_03_ROUTINE_ENGINE_SPEC.md), [guide](PHASE_03_ADMIN_AND_STOREFRONT_GUIDE.md).

## Safety

- A product appears in a routine only when its data is complete, approved and unchanged since.
- Unknown is never treated as safe: not for allergens, combinations, sensitive skin or general care.
- "Not sure" or an unlisted ingredient as an allergy stops the choice completely.
- Before instructions are shown, or a product is swapped, bought or a reminder is sent, everything is checked again. After a change the instructions disappear.
- A routine stores no allergy, skin type, concern, age or score.
- Customers can reach only their own routines.

**This is only as reliable as the product data.** The engine cannot notice a wrong ingredient list.

## Compatibility

Phase 03 removes and changes no existing field. The limits of Phase 02 remain: `skinType`, `ageRange`, `productPreference` and `confidenceScore` can be null, and `metrics` is always empty. An older mobile app can crash on them. The app's source is not in this repository, so it was not tested.

## Decisions made during the work

These are proposals in the code, not approved business rules.

| Topic | What was done | Why |
|---|---|---|
| Two products without an approved rule | Not used together | Unknown must not count as compatible. **It means many rules must be entered** |
| Under 18 and unknown age | Basic routine, only products marked for general care | Continues the Phase 02 rule |
| "Not sure" about sensitivity | Treated like sensitive | Cautious choice |
| Skin type "not sure" | Only products approved for every skin type | No type is invented |
| Not enough products | A partly empty routine with reasons | Better than an unchecked product |
| No choice of basic or complete | Basic | Fewer products |
| Product approved again after a safety change | The routine stays under review until a new one is made | The customer saw the earlier instructions |
| Swap, or using an earlier routine | Earlier routines are never changed | History stays true |
| Days for limited products **(assumed)** | Chosen by the customer only | The brief ends at this point |
| Reminders **(assumed)** | Off until turned on; general text; skipped after one hour | Privacy |
| Cart **(assumed)** | Each product once, nothing without a tap | Avoids surprises |
| At most 30 new routines and swaps in 24 hours **(assumed)** | Then 429 | Every one is kept as history |
| Name **(assumed)** | "My Skin Routine", without "AI" | It uses fixed rules |
| Permission to publish the structure **(assumed)** | The one for approving product data | It has the same reach |

## Recommendations: what Phase 04 must fix

`GET /recommendations` was not changed. It is weaker than the routine engine:

- A product needs **no safety approval** and no complete ingredient list. Declared allergens are left out only when they were recorded.
- A customer who answered "not sure" or named an unlisted allergy still gets suggestions.
- Sensitivity, general care for under 18, restrictions, and rules between products or with a skin type are not checked.
- It returns a `score` that can be mistaken for effectiveness. The storefront does not show it.

Until then, never describe these suggestions as safe or checked.

## Release conditions

| Condition | Who decides |
|---|---|
| Approve the data-use notice, still a draft (`draft-2026-12`), and the texts on the routine page | Owner with legal advice |
| Approve the rule for under 18 and unknown age, and whether a guardian must consent | Owner with legal advice |
| Decide whether customers of the older form are asked again about suggestions | Owner with legal advice |
| Update, test and release the mobile app **before** the backend | Mobile team |
| Enter and approve real product data and compatibility rules | Qualified person and administrators |
| Confirm the scoring weights and the decisions above | Owner |
| Review the Arabic text | Native speaker |
| Check the banners published from the dashboard | Content owner |
| Rehearse the migrations on a recent copy of production | Technical team |

## Remaining risks

- **Few or empty routines at first.** Without approved products and rules, every customer is told that no checked product fits yet.
- A small correction to a safety field interrupts the routines that use the product.
- The weights were not tested on customers.
- Going back to an earlier backend needs preparation; see [Going back](PHASE_03_DATABASE_AND_MIGRATIONS.md#going-back).
- The migration's duration on large tables is unknown.

## Not included

A new recommendation engine, behaviour tracking, photo analysis, outside AI, real product data, the mobile app and deployment. Phase 04 has not been started.

Changed files are listed at the top of each source reference: [backend](PHASE_03_BACKEND_SOURCE_REFERENCE.txt), [frontend](PHASE_03_FRONTEND_SOURCE_REFERENCE.txt).
