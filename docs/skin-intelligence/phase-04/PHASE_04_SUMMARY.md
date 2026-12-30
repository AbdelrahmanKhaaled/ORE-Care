# Phase 04 — Summary

For the project owner. State of 29 December 2026.

| | |
|---|---|
| **Implementation** | **GO.** Recommendations are built and tested, and Phase 03 is closed |
| **Release to customers** | **NO-GO.** Legal decisions, approved product data and the mobile app come first |

Nothing was committed, pushed or deployed. Your development database was not changed, and no real provider was contacted.

## What was built

- **Ten recommendation sections**, such as "Recommended for you", "Similar products", "Frequently bought together", "Buy again" and "Recently viewed". They are on the home page, product pages and a new account page, in Arabic and English.
- **Fixed rules, no artificial intelligence.** The order comes from the skin profile, the customer's activity, how similar products are, sales and your own priority.
- **Honest results.** A section without enough real data stays hidden. General suggestions are never called personal.
- **Customer control:** allow, withdraw, "Not interested", and delete the recorded history.
- **A dashboard page**, Storefront → Recommendations, with the settings, a trial run and simple usage figures.
- **A repaired sales counter.** It had never been filled. It now follows completed orders, without cancelled, refunded or returned items.

## Safety and privacy

- Products are chosen personally only when their data is approved and they fit the customer's allergies, sensitivity, skin type and age. No score or priority can override this.
- If an allergy cannot be checked, no personal suggestion is made.
- Activity is recorded only after the customer agrees to a notice that says so. Withdrawing deletes it.
- Personal suggestions and routines are both **switched off** on the server until you release them.

## Phase 03 is closed

The complete brief was compared with the six choices marked "assumed". Missing parts were added:

- buying only the required products, or one product again;
- a view of how far your approved products reach;
- a server switch;
- a stricter last check before a reminder is sent.

The missing tenth document is [here](../phase-03/PHASE_03_CATALOGUE_AND_RELEASE_READINESS.md). The older suggestions, which were too loose, now follow the same safety checks.

## Test results

| | |
|---|---|
| Automated tests | 3,302 pass: 2,339 backend, 286 dashboard, 677 storefront |
| Tests on a real database | 148 pass |
| Browser tests | 141 pass, none fail, none left out |
| Database change | Rehearsed on empty and filled test databases; earlier data unchanged |
| Speed, with 20,000 products | Home page suggestions take 19 ms for a visitor and about a third of a second for a very active customer |

## What changes as soon as it is deployed

Even with both switches off:

1. **General sections appear** on the home and product pages, such as popular, new and similar products. They use no customer data, and each can be turned off in the dashboard.
2. **The "Best sellers" list in the store follows real sales**, so its order will change. Until now it was sorted by a counter that was always zero.
3. **The older suggestions in the mobile app become stricter.** Until products are approved, they will be mostly empty.

## Before release to customers

1. **Mobile app:** update and test it before the backend is deployed. Phase 02 can make an older app crash.
2. **Legal approval** of the data-use text, the age rule and a guardian's consent, whether activity of customers under 18 may be recorded, and how long activity is kept (180 days is only a proposal).
3. **Approved product data** and the rules between products.
4. **Arabic review** by a native speaker.
5. **Review of your banners** and messages for claims about AI or treatment.
6. **Rehearsal of the database change** on a recent copy of production.
7. **Your explicit approval** to turn on each feature.

## Decisions for you

| Question | Used until you decide |
|---|---|
| How much each signal counts | Profile 35, similarity 25, activity 20, popularity 10, your priority 10 |
| How long "Not interested" lasts | 180 days |
| When products count as "bought together" | At least 5 orders by 3 customers |
| Name of the routine | "My Skin Routine", without "AI" |
| Suggestions in the cart | None, to avoid pressure to buy |

The [implementation report](PHASE_04_IMPLEMENTATION_REPORT.md#decisions-made-during-the-work) lists all of them.

## Known risks

- Personal suggestions will be few until product data is approved.
- With many very active customers at the same moment, home page suggestions took about 1.4 seconds in the test. The rest of the page does not wait for them.
- Leaving a page in the middle of a session renewal can sign a customer out. This is older behaviour, seen during testing and not changed.

## Documents

- [Implementation report](PHASE_04_IMPLEMENTATION_REPORT.md)
- [Recommendation engine](PHASE_04_RECOMMENDATION_ENGINE_SPEC.md)
- [API contracts](PHASE_04_API_CONTRACTS.md)
- [Database and migrations](PHASE_04_DATABASE_AND_MIGRATIONS.md)
- [Dashboard and storefront guide](PHASE_04_ADMIN_AND_STOREFRONT_GUIDE.md)
- [Test and performance report](PHASE_04_TEST_AND_PERFORMANCE_REPORT.md)
- Source references: [backend](PHASE_04_BACKEND_SOURCE_REFERENCE.txt), [frontend](PHASE_04_FRONTEND_SOURCE_REFERENCE.txt)

Phase 05 has not been started and waits for your approval.
