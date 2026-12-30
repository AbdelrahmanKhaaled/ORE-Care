# Phase 00: Architecture, Scoring and Roadmap

Everything here is **[P] PROPOSED DESIGN** unless marked **[V]** (verified) or **[A]** (assumption).

---

## 1. Architecture

```
              admin dashboard                       INBUCO sync
                    |                                    |
                    v                                    v
        product-intelligence  <--------------  products, inventory
        (eligibility, ingredients,              (ERP owned)
         rules, relations)
              |              |
              v              v
   skin-routine        recommendations  <--- orders, reviews, wishlist,
        ^                    ^               cart, product interest
        |                    |
        +---- skin-profile --+  (optional for recommendations)
```

| Module | Responsibility | Status |
|---|---|---|
| `product-intelligence` | Intelligence data, ingredients, rules, relations, completeness | New |
| `skin-profile` | Answers, allergies, owned products | Extend |
| `skin-analysis` | Session shell; explains the profile in words | Keep, replace the mock |
| `skin-routine` | Generation, history, alternatives, reminders | New |
| `recommendations` | Sections, interest, similarity | Extend |

**Independence:** the two features never call each other's engine. Both read intelligence and profile data through services. "Complete Your Routine" and "Your Routine Products" read saved routines through the routine service; if there is none, they are hidden.

**No new infrastructure.** MySQL, the existing job queue and short in-process caches are enough for the known size. A vector database, Redis or an external platform would be justified only by measured need, such as many server instances or tens of thousands of products.

---

## 2. Routine engine

### Order of operations

1. **Load** the profile, rules and approved candidates in a fixed number of queries.
2. **Hard filters.** Any failure removes the product. No score or priority can restore it:
   - product active, `routine_enabled`, review `APPROVED`, ingredients `VERIFIED`
   - step type and period allowed
   - suitable for the declared skin type
   - sensitivity is `SUITABLE` for a customer who reports sensitive skin
   - contains no declared allergen
   - no `BLOCK` rule for this skin type or sensitivity
   - in stock, unless the customer owns it
3. **Choose steps** from the complexity template.
4. **Score** the remaining candidates per step.
5. **Select the combination** (below).
6. **Validate** the final routine again against all rules, then save it with snapshots.

### Steps by complexity (defaults; content needs expert approval)

| Complexity | Morning | Night |
|---|---|---|
| Minimal | Cleanser, moisturizer, sunscreen | Cleanser, moisturizer |
| Standard | + serum | + serum or treatment |
| Full | + toner | + toner and treatment |

### Selecting the combination

- Step templates per complexity are stored in `app_settings`, following the shipping settings pattern.
- Take the best 5 products per step type and search combinations. With 6 distinct step types that is at most 5^6 = 15,625, which is small and predictable.
- Reject combinations that break a `BLOCK` pair rule. `WARN` rules add a warning.
- **Budget applies to the whole routine.** Each distinct product is counted once, even when used morning and night. Owned products cost 0.
- If no full combination fits the budget, drop optional steps first. Never drop sunscreen silently. Return `budget.met: false` with the closest result.
- Use one product per step type and period. Prefer the same cleanser for morning and night.
- Ties are resolved by product id, so the same input always gives the same routine.

### Special cases

| Case | Behaviour |
|---|---|
| No eligible product for a step | Step returned as `UNAVAILABLE`; routine is `PARTIAL` |
| Product sells out later | Saved routine is unchanged; the current view shows it as out of stock and offers alternatives |
| Product fails a rule later | Flag the step and stop its reminders. Never swap silently |
| Owned product in the catalogue | Used if it passes every safety filter |
| Owned product typed by hand | Shown as the customer's own; its compatibility is marked "not checked" |
| Allergy not in our list | **[A]** Do not generate product suggestions; advise checking with a specialist (D3) |
| Metadata changes | History keeps its snapshot |
| Regeneration | Creates a new routine and links the old one |

**Alternatives** are the next-best products that pass the same filters *with the rest of the routine in place*. They are checked again when swapped.

**Tone:** cosmetic guidance only. No diagnosis, appearance rating, defect score or purchase pressure. Every step is optional in the cart.

---

## 3. Review of the proposed routine weights

30 + 25 + 20 + 10 + 10 + 5 = 100, so the arithmetic is correct. The problems are in the definitions.

| Weight | Problem | Improvement |
|---|---|---|
| Skin type 30% | Unsuitable products are already filtered out, so most remaining products get full marks. Tagging a product for all five types is rewarded | 1.0 for a focused match (1-2 types), 0.8 for 3-4, 0.6 for all |
| Concerns 25% | A product tagged with every concern always wins | Matched concerns / customer's concerns, with a small penalty for tagging more than 4 |
| Ingredients 20% | Mixes safety and benefit | Safety becomes a filter. The score covers only key ingredients linked to a concern |
| Preferences 10% | "Simple routine" describes the routine, not a product | Use only product attributes here; complexity controls the steps |
| Budget 10% | A product score cannot guarantee a total | Enforce the total during selection. Score = 1 - price / step share of budget, floor 0 |
| Admin priority 5% | Could promote a poorer match | Keep at 5% maximum and record its effect |

**Recommendation:** keep these weights as version 1 defaults with the corrected definitions, then tune them using routine preview. All component values are between 0 and 1.

---

## 4. Review of the proposed recommendation weights

35 + 25 + 20 + 10 + 10 = 100, also arithmetically correct.

### Problem 1: redistribution can hand control to admin priority

Proportional redistribution for a customer with **no profile, similarity or behaviour** leaves admin priority 10 and popularity 10. Each becomes **50%**, so paid placement would decide half of every new visitor's list.

**Fix:** admin priority is never increased. Only the other weights are redistributed, across the remaining 90%.

| Customer | Profile | Similarity | Behaviour | Popularity | Admin |
|---|---|---|---|---|---|
| All signals | 35 | 25 | 20 | 10 | 10 |
| No profile | 0 | 40.9 | 32.7 | 16.4 | 10 |
| Profile, no behaviour | 70 | 0 | 0 | 20 | 10 |
| Guest or new | 0 | 0 | 0 | 90 | 10 |

In the third row, similarity is also 0 because without activity there is nothing to be similar *to*.

### Problem 2: two kinds of "missing"

- **Missing for the customer** (no profile): the same for every product, so redistribution is fair.
- **Missing for the product** (no skin tags): redistributing would let an untagged product score 100% on popularity alone and beat a well-described one. Score that component **0**, and show the gap as incomplete data in the dashboard.

### Problem 3: similarity and behaviour count the same thing twice

Similarity is measured against products the customer interacted with, which is behaviour. Define them separately:

- **Similarity:** closeness to the customer's 10 strongest recent products.
- **Behaviour:** preference for brands, categories and concerns.

---

## 5. Review of the interaction points

| Issue | Example | Correction |
|---|---|---|
| One purchase counts several times | View 1 + search 2 + cart 7 + purchase 10 = 20 | Use the **strongest** stage per product, not the sum |
| Points promote what was already bought | Purchased item ranks first | Points build interest in *related* products. Purchased items appear only in Buy Again |
| Repeated views can be inflated | Refreshing 50 times | Count one view per 30 minutes; value = min(3, 1 + log2(views)) |
| Only positive signals | Returned item still counts +10 | Add negative signals below |
| "Completed purchase" is undefined | Cancelled orders | Only DELIVERED or PICKED_UP, excluding refunded items |
| No upper limit | Heavy users dominate | Normalize as below |

**Negative signals**

| Signal | Effect |
|---|---|
| Not interested | Hide for 180 days |
| Rating of 1-2 | -8, and exclude the product |
| Returned or refunded | -6 |
| Removed from wishlist | Remove the +6; no penalty |

**Time decay:** `value = points x 0.5^(days / half-life)`

| Signal | Half-life | Example |
|---|---|---|
| View, search | 14 days | 3 points become 1.5 after 14 days |
| Cart, wishlist | 30 days | 6 become 3 after 30 days |
| Purchase, rating | 120 days | 10 become 5 after 120 days |

**Normalization:** `n = 1 - e^(-value / 10)`. A value of 10 gives 0.63 and 20 gives 0.86, so more activity helps but with limits. Negative totals become 0, apart from the exclusions above.

**Popularity:** 90-day delivered units on a logarithmic scale, blended 70/30 with an adjusted rating that pulls products with few reviews towards the store average.

---

## 6. Strategy for each section

All sections remove inactive, disabled, dismissed and out-of-stock products, except where noted.

| Section | Method | Minimum and fallback |
|---|---|---|
| Recommended For You | Weights in section 4 | Always available; popular items for guests |
| Similar Products (**substitutes**) | Admin links first, then same step type or category plus shared concerns, goals and ingredients | 3, then same category |
| Complementary Products (**used together**) | Admin links, then a different step type that shares concerns and breaks no rule | Hidden if under 2 |
| You May Also Like | Mix of similar items and the customer's interests | Falls back to category best sellers |
| Frequently Bought Together | Delivered orders: at least 5 shared orders and lift above 1.2 | Complementary; otherwise hidden |
| Complete Your Routine | Unfilled or unavailable steps of the active routine | Hidden without a routine |
| Buy Again | Received items, oldest first, excluding returned or low-rated | Shows out-of-stock items as unavailable |
| Recently Viewed | Last 20 by time, no scoring | Hidden if empty |
| Your Routine Products | Active routine | Shows real stock status |

**Substitutes and complements never mix.** A product in both lists for the same item is an admin error and is rejected on save.

**Diversity:** at most 2 consecutive products per brand and 4 per category in the first 12. A product appears once across home sections, and sizes of the same item are limited by brand and name.

**A skin mismatch is respected everywhere.** When a profile exists, products with a blocking allergy or `BLOCK` rule are removed from personalized sections. In public product sections, the warning is shown instead.

### Performance

- Jobs precompute similarities, co-purchases and popularity nightly, and again for a product when its intelligence changes.
- A request reads at most 200 candidates, then loads all product details in one query.
- **Stock and status are always read live**, never from the precomputed tables.
- Precomputed reads may be cached in memory for 60 seconds. Personal results are not cached.
- `engine_version` and the settings version are stored with results so they can be explained later.

---

## 7. Roadmap

### Change from the requested phases

**Move bulk editing, templates, completeness and taxonomy screens from Phase 05 to Phase 01.** Phase 03 cannot produce useful routines until enough products have approved data, and staff need these tools to enter it. Phase 05 keeps analytics and refinement.

**Critical path:** D1-D6 → Phase 01 tools → **data entry and expert approval** → Phase 03 → Phase 06.
Phase 02 can run beside data entry. Phase 04 depends only on Phase 01, so it can be released before routines.

---

### Phase 01: Product Intelligence Foundation

| | |
|---|---|
| **Scope** | Intelligence data, ingredients, rules, relations, Arabic taxonomies, admin tools, bulk edit, completeness |
| **Reuse** | Product join tables, `RoutineStepType`, enrichment form components, audit service, permission guard |
| **Backend** | New `modules/product-intelligence/`; changes to `modules/permissions/permissions.catalog.ts`, `modules/skin-profile` (Arabic fields), `app.ts`, taxonomy seeds |
| **Dashboard** | New `features/product-intelligence/` and `/skin-intelligence`; section in `product-detail-view.tsx`; selection and filter in `features/products` |
| **Database** | Phase 01 tables in the gap analysis |
| **API** | Admin intelligence and library endpoints; bilingual option fields |
| **Dependencies** | D3, D4, D5, D6 |
| **Risks** | Wrong data marked approved; form losing edits after stock sync; bulk edit mistakes |
| **Tests** | Sync leaves every new table unchanged; unknown is never eligible; editing safety data cancels approval; version conflicts; permissions; bulk limits and audit |
| **Acceptance** | An admin can complete and approve a product in both languages; completeness is accurate; existing product, cart and order tests pass |
| **Excluded** | Routines, new recommendations, customer-visible changes other than added fields |
| **GO gate** | All tests pass; migration rehearsed on a copy; a reviewer has approved the rules; 20 pilot products completed |

### Phase 02: Skin Analysis and Customer Profile

| | |
|---|---|
| **Scope** | New answers, allergies, owned products, honest replacement for the mock |
| **Reuse** | Profile module, answer history, `SkinAnalyzer` interface |
| **Backend** | `modules/skin-profile/*`, `modules/skin-analysis/*` (new analyzer, copy new fields), `modules/users/users.repository.ts` (deletion) |
| **Storefront** | `features/skin-profile`, `features/skin-analysis`; remove the invented profile in `home-routine.tsx` |
| **Dashboard** | Taxonomy labels already covered in Phase 01; user card per D8 |
| **Database** | Nullable answer columns, allergies, owned products |
| **API** | Questionnaire definition, extended profile, owned products |
| **Dependencies** | D1, D2, D7, D8, ingredient library |
| **Risks** | Old app versions omit new fields; allergies lost when answers are copied |
| **Tests** | Old request bodies still work; analysed skin type always equals the declared one; allergies survive copy and edit; deletion removes everything; ownership |
| **Acceptance** | No customer sees an invented result; all questionnaire text is bilingual |
| **Excluded** | Photo analysis, medical wording, routine generation |
| **GO gate** | Old-client contract tests pass; privacy wording approved |

### Phase 03: AI Skin Routine Engine

| | |
|---|---|
| **Scope** | Generation, history, swaps, cart, reminders, preview |
| **Reuse** | `routines` tables, job queue, notifications, cart `addLines`, idempotency helpers |
| **Backend** | New `modules/skin-routine/` with a pure engine file; `modules/jobs/job-queue.ts` (job type); notification templates; deletion hook |
| **Storefront** | New `features/routine`, following `Results.jpg` |
| **Dashboard** | Routine preview |
| **Database** | Routine changes and alternatives |
| **API** | `/routines` endpoints |
| **Dependencies** | Phases 01 and 02; **enough approved products** |
| **Risks** | Unsafe combination; too few products; duplicate reminders; concurrent generation |
| **Tests** | Property tests: no output ever breaks a filter, at any weight or priority; same input gives same output; budget counts shared products once; partial results; snapshots; concurrency; reminders across time zones |
| **Acceptance** | Works with no external AI; 100 reviewed sample profiles contain no unsafe result |
| **Excluded** | Generative text, automatic product replacement |
| **GO gate** | At least 5 approved products per core step (cleanser, moisturizer, sunscreen) for every skin type; expert sign-off on samples |

### Phase 04: Personalized Recommendation Engine

| | |
|---|---|
| **Scope** | Sections, interest tracking, precomputation, guest support |
| **Reuse** | `RecommendationProvider`, best-seller query, job queue, settings pattern, rate limiter |
| **Backend** | `modules/recommendations/*`, new `optionalAuthenticate`, jobs, settings, deletion hook |
| **Storefront** | `related-products.tsx`, home sections, event sender |
| **Dashboard** | `/settings/recommendations` |
| **Database** | Phase 04 tables |
| **API** | Section, product and event endpoints |
| **Dependencies** | Phase 01, D2, D9, D10 |
| **Risks** | Changed ranking surprises users; event abuse; sparse sales data |
| **Tests** | Weight tables above; no-profile and guest cases; repeated events are no-ops; out-of-stock never shown; constant query count; old response shape |
| **Acceptance** | Useful results with no skin profile; p95 under 300 ms on a production-sized copy |
| **Excluded** | Machine learning, vector search, paid placement |
| **GO gate** | Contract and load tests pass; the old engine can be restored by a setting |

### Phase 05: Dashboard Management and Analytics

| | |
|---|---|
| **Scope** | Section performance, coverage gaps, weight tuning with preview, review reminders |
| **Reuse** | Analytics page, charts, date filters |
| **Files** | `modules/admin/analytics`, `features/analytics`, `features/settings` |
| **Database** | None expected |
| **API** | Extend `/admin/analytics` or add a sub-route |
| **Dependencies** | Phases 03 and 04 |
| **Risks** | Small groups could identify customers |
| **Tests** | Totals match source data; permissions; small groups hidden |
| **Acceptance** | Staff can see which sections work and which products lack data |
| **Excluded** | Individual browsing histories, A/B testing |
| **GO gate** | Figures reconciled with the database; no personal data in reports |

### Phase 06: Final QA and Mobile Handoff

| | |
|---|---|
| **Scope** | Full regression, security and privacy checks, Arabic review, Postman, handoff guide |
| **Reuse** | `qa/`, Playwright suites, Postman collections, `docs/api/` |
| **Files** | Documentation, collections and tests only |
| **Database, API** | None |
| **Dependencies** | All phases |
| **Risks** | Old app versions; missing translations |
| **Tests** | Orders, delivery, pickup, ERP, payment, cart, wishlist, notifications, refunds, returns; deletion; E2E in both languages |
| **Acceptance** | No regression; the mobile team confirms the contracts |
| **Excluded** | New features |
| **GO gate** | Owner, reviewer and mobile sign-off; rollback rehearsed |

---

## 8. Owner decisions

| # | Decision | Recommendation | Needed before |
|---|---|---|---|
| **D1** | Skin scores and confidence are invented but part of the API. Remove them how? | Replace the analyzer; return `metrics: []`; keep the keys. Confirm first that the app accepts an empty list | Phase 02 |
| **D2** | Stop using mock analyses in recommendations now, or wait for Phase 02? | Fix now as a small separate change. It alters live results | Approval now |
| **D3** | Who approves ingredients, rules and instructions? What happens with an unlisted allergy? | Name a qualified reviewer. Give no product suggestions for unlisted allergies | Phase 01 |
| **D4** | Separate permission for safety approval? | Yes, one new code | Phase 01 |
| **D5** | Which products are in scope? The app design also shows hair and body care categories | Face skincare only for routines; all products for recommendations | Phase 01 |
| **D6** | Move bulk edit and completeness to Phase 01? | Yes | Phase 01 |
| **D7** | Retention, consent wording, and what "delete my skin profile" removes | Delete answers, analyses and routines together; 180 days for browsing interest. Needs legal review | Phase 02 |
| **D8** | Which staff may see a customer's skin profile? | Restrict and audit | Phase 02 |
| **D9** | Correct `sort=popularity` to use real sales? | Yes, with Phase 04 | Phase 04 |
| **D10** | Is browsing-based personalization on by default? | Subject to legal advice; always provide an off switch | Phase 04 |
| **D11** | Minimum age | 18+, or add an under-18 option that gives no active treatments | Phase 02 |
| **D12** | Merge the overlapping concerns? | Yes; deactivate duplicates and move product tags | Phase 01 |
