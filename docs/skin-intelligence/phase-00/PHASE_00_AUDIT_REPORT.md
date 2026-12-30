# Phase 00: Existing System Audit

**Features:** A. AI Skin Routine. B. Personalized Recommended Products.
**Audited commit:** `4188409bf8ccc83286568d20c05840ee455605dc`, branch `main`
**Date:** 2026-12-28

Labels used in all Phase 00 documents:

| Label | Meaning |
|---|---|
| **[V]** | VERIFIED EXISTING IMPLEMENTATION: read in the repository, or measured as described |
| **[P]** | PROPOSED DESIGN: does not exist yet |
| **[A]** | ASSUMPTION |
| **[NV]** | NOT VERIFIED: could not be checked in this phase |

Backend paths are shortened: `modules/x` means `backend/src/modules/x`, and `schema.prisma` means `backend/prisma/schema.prisma`. Verbatim excerpts are in `PHASE_00_SOURCE_REFERENCE.txt`.

---

## 1. Key findings

| # | Finding | Severity |
|---|---|---|
| F1 | **The skin analysis result is not derived from the customer's answers.** The analyzer hashes the answers with SHA-256 and uses the bytes to pick a skin type, concerns, five 40-100 scores and a "confidence". | Critical |
| F2 | **Recommendations trust that hash more than the customer.** The analysed skin type is primary (30 points) and the declared one secondary (15). | Critical |
| F3 | **No product carries the data a safe routine needs.** There is no step type, AM/PM eligibility, frequency, structured ingredient, allergen, restriction or compatibility data. | Critical (blocks Phase 03) |
| F4 | **`products.purchase_count` is never written.** `sort=popularity` and the recommendation tie-break therefore ignore sales. | High |
| F5 | **Routine tables exist but no code creates or reads routines.** The storefront routine section is hard-coded and shows an invented skin profile. | High |
| F6 | **No interaction tracking and no optional authentication exist.** Product views and searches cannot be linked to a customer. | High |
| F7 | **ERP sync does not overwrite local enrichment.** This is implemented and tested, so the local/ERP boundary is a sound base. | Positive |
| F8 | **Skin taxonomies and engine reasons are English only.** Skin types, concerns and goals have no Arabic columns. | High |
| F9 | **Account deletion anonymizes the user row, so `ON DELETE CASCADE` never fires for it.** Every new customer table must be added to the deletion code explicitly. | High |

### How F1 and F2 were measured [V]

- The analyzer function was run in memory on 3,150 synthetic profiles. The analysed skin type matched the declared one **19.9%** of the time, which is what chance gives with five types. In **61.2%** of cases none of the declared concerns was "detected".
- In the local development database, 0 of the 15 completed analyses that store a skin type agree with the declared type.

---

## 2. Repository state [V]

| Item | Value |
|---|---|
| HEAD | `4188409`, equal to the last known deployed commit |
| Branch | `main`, 0 ahead and 0 behind the local copy of `origin/main` (no fetch was run) |
| Status at start | One untracked folder, `docs/references/`, which existed before this audit |
| Backend | `backend/`: Express 5, Prisma 7.10, MySQL, Zod 4, TypeScript ESM |
| Admin dashboard | `frontend/`: Next.js 16, React 19, TanStack Query, React Hook Form, Tailwind 4 |
| Storefront | `customer/`: Next.js, same stack |
| Mobile app | Not in this repository. Available material: `docs/postman/ore-care-mobile.postman_collection.json`, `docs/api/mobile-backend-integration-checklist.md`, `docs/designs/screens/` |

Which commit is actually running in production is **[NV]**.

### Conventions the new work must follow [V]

- Flat feature modules with seven files each, and no sub-folders (`docs/architecture/module-conventions.md`).
- A module may use another module's **service**, never its repository. Wiring happens in `app.ts`.
- Every customer router is mounted twice, under the API prefix and under `/api` (`app.ts:317-322` and `app.ts:343-345`). New routers need both.
- UUID v7 ids in `CHAR(36)`, snake_case tables, explicitly named indexes.
- Responses use `{ success, message, data }`; lists use `{ items, pagination }`.

### Checks executed

| Check | Result |
|---|---|
| Backend: skin-profile, skin-analysis, recommendations, wishlist, permissions | 169 tests passed |
| Backend: erp, catalog, admin | 284 tests passed |
| Storefront: skin-analysis, skin-profile, home, product | 100 tests passed |
| Local MySQL: aggregate `SELECT` counts in a read-only transaction, loopback only | Completed |

The full backend suite, the admin dashboard tests, E2E tests, type checks and lint were **not** run. The passing analysis tests confirm that the mock behaves as coded, not that its results are meaningful.

---

## 3. Skin analysis audit (task B)

### 3.1 Actual flow

```
Admin:  no taxonomy management. Skin types, concerns and goals come from seed files.
        Products are tagged in the product enrichment form.
Client: GET  /skin-profile/skin-types | concerns | goals
        POST /skin-profile      -> SkinQuestionnaireResponse + SkinProfile
        POST /skin-analysis     -> hash mock -> AiAnalysisSession + 5 AiAnalysisMetric
        GET  /recommendations   -> flat ranked product list, not a routine
```

The approved app design `docs/designs/screens/Results.jpg` ("Your Beauty Routine") shows a **structured morning routine**: a profile summary, products per step with a benefit line and price, a total and "Add Complete Routine". It shows no skin scores. The backend cannot supply this screen today.

### 3.2 Component status

| Component | Status | Evidence | Decision |
|---|---|---|---|
| Skin type, concern and goal tables | COMPLETE for English, PARTIAL overall | `schema.prisma:556`, `573`, `590`: no `name_ar` | Reuse, add Arabic columns |
| Taxonomy admin management | MISSING | No admin route; only product tagging | Create |
| Overlapping concerns: `WRINKLES`/`AGING`, `DARK_SPOTS`/`PIGMENTATION` | DUPLICATE | `prisma/seeds/skinConcerns.seed.ts` | Merge by deactivating, after approval |
| Questionnaire answers | PARTIAL | `schema.prisma:605` holds skin type, age range, preference, concerns, goals | Extend with nullable columns |
| Sensitivity level, allergies, current routine, complexity, budget | MISSING | No column or endpoint | Create |
| Generic question/answer model | MISSING | Questions are fixed in the API contract and the clients | Do not build (see 3.3) |
| Skin profile CRUD | COMPLETE | `modules/skin-profile/*`; edits keep history | Reuse |
| Skin analysis session storage and API | COMPLETE | `modules/skin-analysis/*` | Reuse the shell |
| Skin analyzer | LEGACY (mock) | `skin-analysis.mock-analyzer.ts:27-66`, default at `skin-analysis.module.ts:35` | Replace behind the `SkinAnalyzer` interface |
| `imageUrl` input | LEGACY | Accepted and stored, never inspected | Keep optional, deprecate |
| Metric scores and confidence | LEGACY | Invented values shown as "Skin scores" (`analysis-report.tsx:121`) | Retire compatibly (decision D1) |
| Product-to-skin mappings | COMPLETE as structure | `ProductSkinType`, `ProductSkinConcern`, `ProductBeautyGoal` | Reuse |
| Results generated from answers | PARTIAL | `modules/recommendations`: flat list | Keep; the routine is a new module |
| `ai_recommendations` table | LEGACY | No code reads or writes it | Leave untouched |
| `ai_skin_advisor` setting | LEGACY | Seeded at `appSettings.seed.ts:55`, never read. Its "3 free sessions a day" limit is not enforced | Supersede |

### 3.3 Recommendation on the questionnaire [P]

Use typed fields, not a free-form question builder. The engine must understand every answer, and an admin-created question would collect sensitive data that no rule reads. Admins manage labels, order and visibility of the options instead.

### 3.4 Further issues [V]

- **No option for customers under 18.** `AgeRange` starts at 18 (`schema.prisma:51`), and 25 belongs to two ranges.
- **"Sensitive" is modelled as a skin type.** A customer cannot be both oily and sensitive.
- **Medical wording in seed text:** "Melasma" and "rosacea-prone". This conflicts with the non-medical positioning.
- **Seeding would revert admin edits.** The seeds update name, description and `isActive` for existing rows (`skinTypes.seed.ts:64`).

---

## 4. Product intelligence and ERP audit (task C)

### 4.1 Field ownership [V]

| Owner | Fields | Evidence |
|---|---|---|
| INBUCO (overwritten by sync) | name, nameAr/En, description, descriptionAr/En, sku, barcode, brand, category link, primary image, prices, onSale, currency, VAT, status, stock, `erpTags`, `erpImages`, `erpFields` | `inbuco.mappers.ts:75-112`, `inbuco.sync.ts:465-546`, `:620-672` |
| ORE Care (never written by sync) | howToUse, ingredients, keyIngredient, tags, isFeatured, skin types, concerns, goals | `products.repository.ts:82`, `admin.validation.ts:88` |
| ORE Care, no editor found | shortDescription, sizeValue, sizeUnit | No admin write path |
| Derived locally | ratingAvg, ratingCount, reservedQuantity | reviews and inventory modules |
| Dead | purchaseCount | Read in three places, written nowhere |

### 4.2 Can sync overwrite or delete local metadata?

**No, in normal operation [V].** Updates list ERP fields explicitly, and missing products are archived, never deleted. Tests cover it: `inbuco-reconciliation.test.ts:103` ("preserves ORE CARE enrichment fields") and `inbuco-notifications.test.ts:109`.

Remaining risks:

| Risk | Detail |
|---|---|
| Product recreated in INBUCO | A new ERP id creates a new local product with no intelligence. The old data stays on the archived product. |
| Cleanup script | `catalog-cleanup.ts:126-127` permanently deletes `LEGACY-` products, their metadata and their routine steps. It is manual and guarded. |
| Changed formula | INBUCO can change a name or description while the local ingredient list stays the same. Nothing flags it for review. |
| `erpTags` / `erpFields` | Stored raw because INBUCO has not documented their meaning. They must never feed safety rules automatically. |
| Lost admin edits | The form is keyed by `product.updatedAt` (`product-detail-view.tsx:202`), and stock sync changes that value. A refetch during editing can remount the form and discard unsaved input. |

### 4.3 Support matrix

| Capability | Status | Note |
|---|---|---|
| Suitable skin types, concerns, goals | COMPLETE | Untagged and unsuitable look the same |
| Ingredients | PARTIAL | One free-text field; cannot be matched safely |
| Allergens | MISSING | |
| Usage instructions | PARTIAL | `howToUse`: one language, no approval state |
| Step type | MISSING on products | The `RoutineStepType` enum exists and can be reused |
| Morning/evening eligibility, frequency | MISSING | |
| Restrictions, compatibility | MISSING | |
| Similar and complementary products | MISSING | |
| Routine and recommendation eligibility | MISSING | |
| Admin priority | PARTIAL | Only the boolean `isFeatured` |
| Completeness | MISSING | |

### 4.4 Variants

There are **no product variants** [V]. Migration `20261129120000_inbuco_catalog_realignment` dropped `product_variants`, and `docs/implementation/inbuco-phase1-design.md:50` says never to reintroduce the concept under another name. Every size is a separate product.

**[P]** Variant inheritance therefore does not apply. Use "copy intelligence from another product" and templates. Copies start as unapproved.

### 4.5 Data readiness (local development database only) [V]

| Active products | Count | With skin types, ingredients or usage text |
|---|---|---|
| Mobile test catalogue (`MOBILE-` ids) | 50 | 50 |
| All other active products | 21 | **0** |

Production volumes and completeness are **[NV]**. If production looks similar, data entry is the longest task in the project.

---

## 5. Routine audit (task D)

| Component | Status | Evidence |
|---|---|---|
| `Routine`, `RoutineStep` tables | PARTIAL | `schema.prisma:717`, `734` |
| Routine generation, templates, API | MISSING | The only code references delete rows |
| Storefront routine section | LEGACY | `home-routine.tsx:22` hard-codes the steps. `:52` shows "Combination Skin, Acne Concern" to everyone under the text "Based on your skin analysis" (`:167`). It appears on the home page, category pages and every product page. |
| Reminders | PARTIAL | `NotificationType.ROUTINE` exists; nothing sends it |
| Durable scheduling | COMPLETE, reusable | `modules/jobs/job-queue.ts` |
| Alternatives, owned products | MISSING | |
| External AI integration | MISSING | No AI SDK or provider call; `AI_PROVIDER=mock` only |

**Face Analysis currently returns a product list, not a structured routine.** The analysis response also contains an always-empty `recommendations` array (`skin-analysis.service.ts:209`).

What blocks reuse of the routine tables as they are:

1. `product_id` is required, so a partial routine with an empty step cannot be stored.
2. There is no snapshot of name, instructions or reasons, so history would change with the product.
3. "One active routine per user" is documented but not enforced by the database.
4. There are no columns for times, frequency, reasons, warnings, alternatives or engine version.

**Old rows exist.** The local database holds 15 routines and 45 steps written by a seed file that has since been deleted. Production may contain such rows too **[NV]**, so new endpoints must not present them as real routines.

---

## 6. Recommendations audit (task E)

| Component | Status | Evidence |
|---|---|---|
| `GET /recommendations` | PARTIAL | Skin match only. Empty without a skin profile; requires sign-in |
| Scoring engine | COMPLETE for its scope | `recommendation.engine.ts`: pure function behind a provider interface |
| "You may also like" | PARTIAL | Client-side: same category or brand by "popularity" (`product-detail.ts:44`) |
| Best sellers | COMPLETE | `catalog.repository.ts:248`: real sales, `GROUP BY` on every request |
| `sort=popularity` | Defective | Uses the dead counter, so it effectively sorts by rating |
| Featured products | COMPLETE | `isFeatured` |
| Similar, complementary, bought together, buy again, recently viewed | MISSING | Reordering a whole order exists (`POST /orders/:id/reorder`) |
| Negative feedback | MISSING | |

### Engine behaviour to correct

- **Out-of-stock products are ranked** alongside available ones; `inStock` is only reported.
- **Truncation happens before scoring.** Up to 500 candidates are taken by featured flag and rating (`recommendations.repository.ts:128`), then scored. A large catalogue could lose the best matches.
- **All matches are scored on every request**, including each page.
- `productPreference` and `ageRange` are collected but not used.
- Reasons are English sentences, not translatable codes.

### Which signals need a client event?

| Signal | Source today | Client event needed? |
|---|---|---|
| Completed purchase | `orders` + `order_items`, DELIVERED or PICKED_UP | No |
| Rating | `product_reviews` | No |
| Wishlist | `wishlist_items` with `created_at` | No. Removals leave no trace |
| Cart | `cart_items` | No. Rows are deleted at checkout |
| Refund or return | after-sales tables | No |
| Product view | None | **Yes** |
| Repeated view | None | No; derived from views |
| Search interest | None | **Yes**, as "opened a product from search" |
| Not interested | None | **Yes** |
| Recommendation shown or clicked | None | **Yes** |

Server-side view counting is not reliable here: the product endpoint has no user identity, and the storefront also calls it to build page metadata (`products/[slug]/page.tsx`), so views would be counted twice.

Direct product reviews accept only DELIVERED orders (`reviews.repository.ts:156`), so customers who collect an order can rate only through the order review. This slightly under-counts ratings and is outside this project's scope.

### Volume and performance

- Local: 71 active products, 143 orders, 43 orders with more than one product. Production is **[NV]**.
- Existing indexes cover purchase, wishlist and review lookups by user or product.
- Catalogue search uses `contains` across eight columns and does not use the existing full-text index.
- 43 multi-product orders are too few for reliable "bought together" results. That section needs a minimum-support rule and a fallback.

---

## 7. Admin dashboard audit (task G)

### Reusable parts [V]

| Need | Reuse |
|---|---|
| Multi-select, toggle, field | `ChipMultiSelect`, `ToggleSwitch`, `FormField` in `components/shared/form-fields.tsx` |
| Cards, headers, tables, dialogs | `SurfaceCard`, `CardHeading`, `PageHeader`, `TableCard`, `ConfirmDialog` |
| Settings with audit | `features/settings` and `shipping-settings.service.ts:56` (row lock plus audit entry) |
| Charts | `features/analytics`, including `skin-statistics-card.tsx` |
| Permissions | `Can`, `lib/permissions.ts`, `lib/route-permissions.ts` |

Gaps: no generic tabs component, no row selection in the product table, no product picker, and an English, left-to-right interface only.

### Where each request belongs [P]

| Requested | Placement | New screen? |
|---|---|---|
| Product Intelligence tab | Section on `/products/[id]` | No |
| Similar and complementary products | Same section | No |
| Completeness | Column and filter on `/products` | No |
| Bulk editing, apply template | Selection bar on `/products` | No |
| Skin analysis, types, concerns, goals | One "Skin Intelligence" screen with tabs | Yes |
| Ingredients library, compatibility rules | Tabs on that screen | No |
| Intelligence and routine templates | Tabs on that screen | No |
| Routine preview | Tab on that screen, using synthetic profiles only | No |
| Recommendation settings | `/settings/recommendations` | Yes |
| Recommendation analytics | Section on `/analytics` | No |

Thirteen requests become **two new screens**.

Permissions: reuse `PRODUCTS_UPDATE`, `SETTINGS_*` and `ANALYTICS_VIEW`. Add one code, for approving safety data, so the person entering data need not be the one approving it (decision D4).

---

## 8. Security, privacy and reliability (task I)

### Already sound [V]

- User ids come from the token only. Another user's analysis returns 404.
- Provider, raw output and error text are not returned to customers.
- Request logs contain method and URL, not bodies.
- Account deletion removes routines, skin profiles, analyses and answers (`users.repository.ts:384-390`).

### Risks

| Risk | Evidence | Mitigation [P] |
|---|---|---|
| New personal data survives account deletion | The user row is updated, not deleted | Add each new table to `deleteAccount`, with a test |
| Profile deletion breaks or leaves data behind | `skin-profile.repository.ts:122`: answers linked to an analysis are kept. A restrictive foreign key from routines would make the deletion fail | `SET NULL`; define what a customer's "delete" covers (D7) |
| Broad staff access to skin data | `GET /admin/users/:id` returns skin type, concerns and goals with `USERS_VIEW`; the read is not audited | Decide the access level (D8) |
| Unlimited analyses | Each POST adds a session, five metrics and usually a copied answer set; there is no rate limit | Rate limit by user |
| Rate limiter is per process | `common/utils/rate-limiter.ts` | Acceptable for one instance; instance count is **[NV]** |
| Event abuse | No endpoint yet | Batch and rate limits, counting window, known products only |
| Search terms in logs | The URL is logged (`requestLogger.middleware.ts:53`) | Never put skin data in a query string |
| Stale stock | Stock arrives by notification and daily reconciliation, which is off by default | Check stock when serving and again when adding to the cart |
| Concurrent generation | No database guard | Unique `active_user_id`, following the pattern at `schema.prisma:1657` |
| External AI | None today | No profile data leaves the system without consent and a policy |

How Saudi data-protection law classifies this data needs a legal answer **[NV]**. The design treats it as sensitive.

---

## 9. Not verified

- Production commit, data volumes, data completeness and number of server instances.
- The mobile app's code, and whether it displays the metric scores.
- The meaning of INBUCO `tags` and `fields`.
- Whether `ingredients` and `howToUse` texts were ever reviewed by a qualified person.
- Query performance at production scale. No load test or `EXPLAIN` was run.
