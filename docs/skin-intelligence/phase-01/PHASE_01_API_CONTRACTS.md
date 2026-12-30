# Phase 01: API Contracts

For developers of the dashboard, the storefront and the mobile app.

## Customer APIs

No route, field name, status code or authentication requirement changed. Some values did:

| Endpoint | What is different |
|---|---|
| `GET /recommendations` | Ranking uses the questionnaire only. `basedOn.skinAnalysis` is always `false`. Scores, order and reasons can differ. Products switched off for recommendations are left out |
| `POST /skin-analysis`, `GET /skin-analysis/:id` | Skin type, concerns, headline and summary repeat the customer's answers instead of invented findings, also for older analyses |
| `GET /skin-profile/concerns` | Merged concerns appear once (8 options instead of 10). The older ids are still accepted when a profile is saved |
| `GET /skin-profile`, product filters by concern | An older concern is shown and matched as the one it was merged into |

`confidenceScore` and `metrics` remain in the analysis response as placeholders for existing clients. They are not measurements and must not be displayed.

Public product responses contain no intelligence, review state, notes or priority.

## Admin APIs

Prefix: `/api/admin/product-intelligence` (also `/api/v1/admin/...`). Every route needs an admin access token.

| Permission | Allows |
|---|---|
| `PRODUCTS_VIEW` | Reading |
| `PRODUCTS_UPDATE` | Editing, submitting for review, bulk changes, shared lists, draft rules |
| `PRODUCT_INTELLIGENCE_APPROVE` (new) | Approving, requesting a revision, approving or withdrawing a rule |

Super admins have all three. The same admin may enter and approve.

### Products

| Method and path | Purpose |
|---|---|
| `GET /options` | Active options for forms |
| `GET /summaries?ids=` | Short status for up to 100 products |
| `GET /products/:id` | Everything about one product |
| `GET /products/:id/history?page&limit` | Changes and decisions |
| `PATCH /products/:id` | `{ expectedVersion, changes }` |
| `PUT /products/:id/relations` | `{ expectedVersion, similar, complementary }`; each list is replaced as a whole |
| `POST /products/:id/submit` | `{ expectedVersion, note? }` |
| `POST /products/:id/approve` | `{ expectedVersion, note? }` |
| `POST /products/:id/request-revision` | `{ expectedVersion, note }` |

`GET /products/:id` returns `product`, `intelligence`, `labels`, `ingredientsReview`, `completeness`, `eligibility`, `review`, `applicableRules` and `relations`. A product nobody has edited is an empty draft at version 0.

Editable fields: `careClass`, `routineStepId`, `useMorning`, `useEvening`, `usageFrequency`, `maxUsesPerWeek`, `instructionsAr`, `instructionsEn`, `applicationNotesAr`, `applicationNotesEn`, `ingredientsDeclaration`, `ingredientsSource`, `ingredients`, `allergenDeclaration`, `allergens`, `sensitiveSkin`, `restrictionStatus`, `warningsAr`, `warningsEn`, `routineEnabled`, `recommendationEnabled`, `adminPriority`, `skinTypeIds`, `skinConcernIds`, `beautyGoalIds`. Any other field, including every INBUCO field, is rejected with 422.

### Bulk changes

`POST /bulk/preview` with `{ productIds, source }` saves nothing. `POST /bulk/apply` takes `{ items: [{ productId, expectedVersion }], source, confirm: true, confirmedCount, confirmOverwrite? }`. The limit is 100 products.

| `source.type` | Content |
|---|---|
| `OPERATIONS` | `operations: [{ op, field, value }]`. Single values: `SET`, `CLEAR`. Lists: `ADD`, `REMOVE`, `REPLACE`, `CLEAR` |
| `TEMPLATE` | `templateId`, `mode` |
| `PRODUCT` | `productId`, `mode`, `includeProductFacts` |

`mode` is `FILL_EMPTY` (default) or `OVERWRITE`. Anything that can replace or empty a value also needs `confirmOverwrite: true`. Each product is saved separately, so the response lists the result per product.

### Shared lists

`GET`, `POST` and `PATCH /:id` for `/ingredients`, `/ingredient-groups`, `/routine-steps`, `/compatibility-rules`, `/templates` and `/taxonomies/{skin-types|skin-concerns|beauty-goals}`. Rules also have `POST /:id/approve` and `POST /:id/withdraw`. There is no delete: entries are deactivated.

### Product list filters

`GET /admin/products` accepts these extra query parameters. Its response is unchanged.

| Parameter | Values |
|---|---|
| `careClass` | `UNCLASSIFIED`, `FACE_SKINCARE`, `BODY_CARE`, `HAIR_CARE`, `OTHER` |
| `completeness` | `NOT_STARTED`, `INCOMPLETE`, `COMPLETE` |
| `reviewStatus` | `DRAFT`, `PENDING_REVIEW`, `APPROVED`, `NEEDS_REVISION` |
| `routineEligibility`, `recommendationEligibility` | `ELIGIBLE`, `NOT_ELIGIBLE` |
| `missingField` | One code from the list below |

### Errors

| Status | Meaning |
|---|---|
| 401, 403 | Not signed in; missing permission |
| 404 | Not found, or the product was deleted |
| 409 | `details.reason: STALE_VERSION` means someone else saved first: reload. Also returned for duplicates and for steps that do not fit the current status |
| 422 | Invalid data (`errors: [{ path, message }]`), or incomplete data (`details.missingFields`) |

### Codes

- **Missing fields:** `CLASSIFICATION`, `ROUTINE_STEP`, `USAGE_PERIOD`, `USAGE_FREQUENCY`, `INSTRUCTIONS_AR`, `INSTRUCTIONS_EN`, `INGREDIENTS`, `ALLERGENS`, `SKIN_TYPES`, `SENSITIVE_SKIN`, `RESTRICTIONS`, `CONCERNS_OR_GOALS`
- **Not eligible for routines:** `PRODUCT_NOT_FOUND`, `PRODUCT_INACTIVE`, `NOT_CLASSIFIED`, `NOT_FACE_SKINCARE`, `ROUTINE_DISABLED`, `METADATA_INCOMPLETE`, `INVALID_USAGE_CONFIGURATION`, `STEP_INACTIVE`, `NOT_APPROVED`, `APPROVAL_STALE`, `BLOCKED_FOR_ALL_SKIN_TYPES`
- **Not eligible for recommendations:** `PRODUCT_INACTIVE`, `RECOMMENDATION_DISABLED`
- **Compatibility:** `BLOCK`, `WARN`, `ALLOW`, `UNKNOWN`. `UNKNOWN` means that no approved rule covers the pair. Never treat it as compatible.

## For Phase 02

`ProductIntelligenceService.evaluateRoutineEligibility(productIds)` returns, per product, whether it is eligible, every reason why not, and the skin types it is blocked for. It is internal: no customer endpoint uses it. Stock, budget and the customer's own allergies are not part of it.
