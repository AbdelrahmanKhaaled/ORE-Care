# Phase 04 — Implementation report

For the project owner's technical team. State of 29 December 2026: branch `main`, based on commit `4188409`, nothing committed.

**Implementation: GO. Release to customers: NO-GO** until the [release conditions](#release-conditions) are met.

The brief was complete: its last line is the agreed end marker.

## Phase 03 closure

These changes were made in Phase 04. The Phase 03 documents keep their original results; only the missing tenth document was added.

| Item | Found | Done |
|---|---|---|
| A1 Reminders | Frequency, time zone, opt-in, one per day and cancellation were in place | The last check now runs under the customer's lock, in the same transaction that stores the notification: routine, revision, permission and account. Tested against deletion at the same moment (15 trials) |
| A2 Cart | Only "all products" or chosen steps; an owned product could not be bought again | `scope: "REQUIRED"` and `includeOwned`. Buttons for one product, the required ones and "Buy again" |
| A3 Storefront | Hidden links only, no server switch | `SKIN_ROUTINE_ENABLED`, off by default and checked by the API |
| A4 Dashboard | No view of the coverage | Coverage endpoint and card |
| A5 Privacy | Deletion removed routines; waiting jobs ended by themselves | Waiting reminder jobs and sent routine notifications are now deleted too |
| A6 Performance | Not measured on a large catalogue | Measured with 12,000 approved products: 0.37 s. At most 150 products per step are read. The skipped browser test now runs |
| A6 Documents | Nine of ten | [Catalogue and release readiness](../phase-03/PHASE_03_CATALOGUE_AND_RELEASE_READINESS.md) added |
| A7 Database | The earlier container was gone | New own container on port 3319. All 26 migrations rehearsed before a new one was added. Port 3317 was never used |

**Partial success in the cart:** each product is added on its own. One that is sold out is reported and does not stop the others. Repeating the request adds nothing twice.

### Choices marked "assumed" in Phase 03

| Choice | Result of the comparison with the complete brief |
|---|---|
| Customers choose the days for limited products | **Confirmed.** The approved number per week stays the maximum |
| Reminders off by default, neutral text, skipped after one hour | **Confirmed**, with the stronger last check above |
| Cart: each product once, nothing without a tap | **Confirmed and extended**, see A2 |
| At most 30 new routines and swaps in 24 hours | Not in the brief. Kept as protection; owner may change it |
| Name "My Skin Routine" | Not decided by the brief. Kept; owner decides |
| Publishing the structure needs the permission for approving product data | Not in the brief. Kept; owner may change it |

### Gaps of the older suggestions

`GET /recommendations` now applies the same personal checks as the new sections: approved data, allergies, sensitivity, skin type and general care. "Not sure" or an unlisted allergy returns an empty list. Request and response are unchanged. It still returns `score`, because the mobile app may read it; do not show it as a suitability percentage.

This endpoint is not behind the new switch, because it already exists for customers. **After deployment it returns mostly empty lists until products are approved.**

## What was built

### Backend

| Part of the brief | Where, in `backend/src/modules/recommendations/` |
|---|---|
| Events, feedback, limits, history | `behaviour.ts`, `recommendations.validation.ts` |
| Signed context of each section | `recommendation-context.ts` |
| Interest of a customer, decay | `interest.ts` |
| Similarity, substitutes | `similarity.ts` |
| Finding possible products, manual links | `candidates.repository.ts` |
| Personal safety checks | `personal-eligibility.ts` |
| Ranking and variety | `ranking.ts` |
| The ten sections, cold start | `sections.service.ts` |
| Reasons and titles | `recommendation-texts.ts` |
| Completed purchases | `purchase-evidence.ts` |
| Popularity, bought together, usage, sales counter | `refresh.service.ts` |
| Settings, trial run, status | `recommendation-settings.ts`, `recommendations.admin.ts` |

Also `features/features.ts` for the switches and `optional-auth.middleware.ts` for endpoints that serve guests and customers.

**Reused:** product relations and approval (Phase 01), `SkinProfileContextService`, consent and deletion (Phase 02), the routine module (Phase 03), job queue, settings table, permissions, audit log, rate limiter, product cards and design system. No dependency, provider or infrastructure was added.

### Different kinds of eligibility

| Kind | Decides | Where |
|---|---|---|
| Catalogue | May the product be seen and bought | Unchanged |
| Commercial | On sale, in stock, not switched off for recommendations | Every section except the customer's own lists |
| Personal | May it be chosen for this customer | "Recommended for you", personal "You may also like", older suggestions |
| Routine | May it be part of a routine | Only the routine module |

### Dashboard and storefront

- **Dashboard:** page Storefront → Recommendations; coverage card in the routine tab.
- **Storefront:** sections on Home and product pages, page `/account/recommendations`, routine buttons, updated notice in the privacy panel. Links to features that are not released are hidden.

Details: [engine](PHASE_04_RECOMMENDATION_ENGINE_SPEC.md), [guide](PHASE_04_ADMIN_AND_STOREFRONT_GUIDE.md).

## Defects found on the way and fixed

| Defect | Effect | Fix |
|---|---|---|
| `products.purchase_count` was never written | "Popular" sorting meant nothing | Calculated from completed orders every six hours |
| A query for "bought together" compared all order lines with each other | More than two minutes with 300,000 lines | Read in pages and counted in the application: about 12 s |
| The popularity query could not use its index | 125 ms, three times per page | Index with the matching order. Visitor home page from 154 to 20 ms |
| New code failed for customers with a skin type but no concern or goal | Error on their page; found by a browser test before release | Fixed, and every combination of answers is now tested |
| A speed test was stopped after 5 s although it allows 20 s | Failed now and then on a busy machine | The runner waits longer than the test's own limit, which is unchanged |

## Differences from the brief

| Brief | What was done | Why |
|---|---|---|
| Events for adding to and removing from cart or wishlist, ratings, purchases | Not stored as events. The current cart, wishlist, ratings and orders are read | One source of truth. A removed product stops counting at once, and a repeated order update cannot count twice |
| Relevant product search | Only "a product was opened from search results". Search words are not sent | Search words can reveal health information |
| Category interaction | Derived from the products viewed | No further tracking needed |
| Product variants | Not applicable | The catalogue has no variants; each product is one item |
| Sections in the cart | None | No existing pattern in the cart, and it could feel like pressure |
| Separate exclusion list | Existing switch "Can be recommended" on each product | It already existed |

## Decisions made during the work

These are proposals in the code, not approved business rules. Values in the dashboard can be changed there.

| Topic | Used now | Change in the dashboard |
|---|---|---|
| Ranking shares and points per action | As proposed in the brief | Yes |
| Half of the points left after | Views 14 days, cart and wishlist 30, purchases and ratings 120 | Yes |
| "Not interested" | 180 days, for that product only | Yes |
| Bought together | 5 orders, 3 customers, 1.2 times more often than by chance | Yes |
| Popularity | Last 90 days; 70 % orders, 30 % ratings | Window only |
| Store priority | At most 10 % | Up to that maximum |
| Activity kept and used | 180 days; deleting older rows is **off** | Yes |
| Permission given before the notice named activity | Profile only; the customer is asked again | No |
| Fewer than 3 personal results | A general section with its own title | No |
| Known allergens | Hidden from every section that suggests something, general ones included, for customers who gave permission. Without permission the answers are not read | No |
| Unknown ingredients | Never chosen personally. May appear in general sections, without any claim | No |
| Under 18 and unknown age | Only products confirmed for general care | No |
| Release | Server settings, not a dashboard button | No |

## Release conditions

| Condition | Who decides |
|---|---|
| Update and test the mobile app **before** the backend is deployed | Mobile team |
| Approve the data-use notice `draft-2026-12-b`, including the use of activity | Owner with legal advice |
| Approve the rules for age and guardian, and whether activity of customers under 18 may be recorded. **The software does not prevent it today** | Owner with legal advice |
| Decide about customers of the older form, whose earlier permission is still accepted for the profile | Owner with legal advice |
| Approve the retention period, then turn deletion on | Owner with legal advice |
| Enter and approve real product data and rules between products | Qualified person and administrators |
| Review the Arabic text | Native speaker |
| Review banners and messages managed in the dashboard | Content owner |
| Rehearse the migrations on a recent copy of production | Technical team |
| Authorise the release of each feature | Owner |

## Remaining risks

- **Few personal suggestions at first**, until products are approved.
- **Many active customers at once.** With 10 at a time in one process, the home sections took 1.4 s (median). Several processes, or a short cache for each customer, would help. Measure on the real server first.
- **The refresh needs memory:** up to 1 GB for the process in the test with 100,000 orders. It grows with the orders of the last year.
- **Several servers.** The limit of 60 event requests per minute counts per process.
- **Session renewal.** Leaving a page while the session is being renewed can sign a customer out. This is older behaviour, seen in tests and not changed.
- **Clicks do not prove sales.** The usage figures show an order after a click, not its cause.
- The weights were not tested on real customers.

## Not included

Outside AI, photo analysis, diagnosis, Phase 05 analytics, the mobile app, real product data, automatic approval and deployment. Phase 05 has not been started.

Every changed file is listed at the top of the source references: [backend](PHASE_04_BACKEND_SOURCE_REFERENCE.txt), [frontend](PHASE_04_FRONTEND_SOURCE_REFERENCE.txt).
