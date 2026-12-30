# ORÈ CARE — Recommendations Module API Specification

**Document Version:** 2.0.0  
**Status:** Implemented (Rule-based)  
**Date:** 2026-12-29  
**Base Path:** `/api/recommendations` (also mounted under `/api/v1/recommendations`)  
**Security:** Bearer JWT access token required for `GET /recommendations`; the endpoints below say what they need  

> **New in 2.0.0: sections for the home and product pages, events and feedback.**
>
> | Method and path | Purpose |
> |---|---|
> | `GET /features` | Which features are released |
> | `GET /recommendations/home` | Sections for the home page |
> | `GET /recommendations/products/:productId` | Sections for a product page |
> | `GET /recommendations/sections/:section` | One section |
> | `POST /recommendations/events` | Views, impressions and clicks |
> | `PUT`, `DELETE /recommendations/feedback/:productId` | "Not interested", and undo |
> | `DELETE /recommendations/history` | Delete the recorded activity |
> | `/admin/recommendations/*` | Settings, trial run, status, refresh |
>
> - Requests, answers and errors: [Phase 04 API contracts](../skin-intelligence/phase-04/PHASE_04_API_CONTRACTS.md)
> - Rules and scoring: [Recommendation engine specification](../skin-intelligence/phase-04/PHASE_04_RECOMMENDATION_ENGINE_SPEC.md)
>
> **Added in Phase 05 (nothing was removed):**
>
> - Section answers have `activity`: `ALLOWED`, `AGE_RESTRICTED`, `NOT_ALLOWED`, `NOTICE_OUTDATED`, or `null` for guests. Send `PRODUCT_VIEW` only when it is `ALLOWED`. Nothing is linked to customers under 18 or of unknown age.
> - `PUT /recommendations/feedback/:productId` can answer 409 `AGE_RESTRICTED`.
> - See [Phase 05 API contracts](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md#11-changes-to-customer-endpoints). Analytics for the dashboard: [skin-intelligence-admin.md](skin-intelligence-admin.md).
>
> **Changed in Phase 06:**
>
> - Only customers who said they are 18 or older get anything chosen from their answers or activity. This now also covers `GET /recommendations`: for a customer under 18 or of unknown age it answers with an empty list. Sections still answer, with general lists only; `personalization` can be `ON` while `activity` is `AGE_RESTRICTED`.
> - Products with a declared allergen stay hidden from these customers in every section.
> - The mobile contract with examples: [Phase 06 mobile API contracts](../skin-intelligence/phase-06/PHASE_06_MOBILE_API_CONTRACTS.md).
>
> The rest of this document describes `GET /recommendations`, which stays for existing apps. New clients use the sections.

---

## 1. Overview

This module returns personalized, ranked product recommendations. Each item includes a match score and the reasons behind it.

It uses a **rule-based scoring engine**, with no AI, machine learning or external APIs. The engine sits behind the `RecommendationProvider` interface, so an AI provider can replace it later without changing the service, routes or response shape:

```ts
createRecommendationsModule({ database, provider: myAiProvider });
```

Recommendations are computed on demand and are **not persisted**. `AiRecommendation` exists in the schema but is not written to.

> **Changed in 2.0.0.** Only products that pass every personal check are returned: approved and complete data, allergies, sensitivity, skin type and general care. A customer who is not sure about allergies, or named an unlisted one, gets an empty list. Request and response are unchanged.
>
> **Changed in 1.2.0.** The request and response are unchanged.
>
> - Customers who used the new questionnaire get suggestions only after allowing them (`PUT /api/skin-profile/privacy`). Customers of the older form keep them until they decline.
> - Products with an allergen the customer declared are left out.
> - Since 1.1.0, ranking uses only the customer's declared answers, never a skin analysis.
> - They are only as reliable as the product data. Never describe them as safe or as medical advice.

### Models used

| Model | Usage |
|---|---|
| `User` | Authenticated requester |
| `SkinProfile` → `SkinQuestionnaireResponse` | Skin type, concerns and beauty goals |
| `Product` | Candidates (`status = ACTIVE`, `deletedAt = null`) plus rating, featured flag and purchase count for tie-breaks |
| `ProductSkinType`, `ProductSkinConcern`, `ProductBeautyGoal` | Product targeting metadata used for matching |
| `ProductIntelligence` | Approval, ingredients, allergens, suitability and `recommendationEnabled`. Products without approved data are not candidates |
| `Inventory` | Stock status (sellable = `erpAvailable − reservedQuantity`); prices come from the product's ERP price fields |
| `Category`, `Brand`, `ProductImage` | Response data and optional filters |

---

## 2. Endpoint

### `GET /api/recommendations`

| Query | Type | Default | Rules |
|---|---|---|---|
| `page` | int | 1 | ≥ 1 |
| `limit` | int | 20 | 1–50 |
| `category` | slug | — | Only products in this active category |
| `brand` | slug | — | Only products of this active brand |

---

## 3. Recommendation Flow

1. Take the user from the access token. No user id is accepted from the client.
2. Load the user's skin profile. If there is **no profile**, the customer did not allow suggestions, or is under 18 or of unknown age, return an empty `items` list with `basedOn.skinProfile: false`.
3. Fetch candidate products. A candidate must meet all of these:
   - `ACTIVE` and not soft-deleted
   - linked to at least one of the target skin types, concerns or goals
   - not switched off for recommendations by an admin
   - passes the [personal safety checks](../skin-intelligence/phase-04/PHASE_04_RECOMMENDATION_ENGINE_SPEC.md#3-personal-safety-checks)
   - matches the optional category and brand filters

   At most 500 candidates are loaded per request.
4. Score and rank the candidates with the engine, then paginate.

Concerns that were merged (for example `AGING` into `WRINKLES`) count as the concern they were merged into, for the customer and for the product.

---

## 4. Scoring Rules (`recommendation.engine.ts`)

### Inputs

- **Skin type.** The profile's skin type.
- **Concerns.** The profile's concerns.
- **Goals.** The profile's beauty goals.

### Points

| Rule | Points | Max counted |
|---|---|---|
| Matches the skin type in the profile | +30 | 1 |
| Matches a concern in the profile | +20 | 3 concerns |
| Matches a profile beauty goal | +15 | 2 goals |

### Normalisation and ranking

- **Score.** `score = round(rawPoints / bestPossiblePointsForThisUser × 100)`, clamped to 1–100. A product matching everything the user cares about scores 100.
- **Zero matches.** Products that match no rule are excluded.
- **Order.** Sorted by score, then featured flag, then rating, then purchase count, then name.
- **Reasons.** Every matched rule adds one reason, for example:
  - `Matches oily skin`
  - `Targets acne concern`
  - `Supports your hydration goal`

---

## 5. Response Examples

### With a skin profile (`200`)

```json
{
  "success": true,
  "message": "Recommendations retrieved successfully",
  "data": {
    "items": [
      {
        "product": {
          "id": "01923e30-0000-7000-8000-000000000101",
          "name": "Oil Control Gel Cleanser",
          "slug": "oil-control-gel-cleanser",
          "shortDescription": "Gentle foaming gel for oily skin",
          "keyIngredient": "Niacinamide",
          "sku": "LRP-OIL-GEL",
          "brand": { "id": "0192...", "name": "La Roche-Posay", "slug": "la-roche-posay" },
          "categories": [{ "id": "0192...", "name": "Cleansers", "slug": "cleansers" }],
          "primaryImage": "https://cdn.orecare.com/products/oil-control-gel.jpg",
          "price": 450,
          "regularPrice": 450,
          "salePrice": null,
          "compareAtPrice": null,
          "onSale": false,
          "currency": "SAR",
          "inStock": true,
          "availableQuantity": 12,
          "ratingAvg": 4.6,
          "ratingCount": 128
        },
        "score": 100,
        "reasons": [
          "Matches oily skin",
          "Targets acne concern",
          "Targets large pores concern",
          "Supports your oil control goal"
        ]
      }
    ],
    "basedOn": { "skinProfile": true, "skinAnalysis": false },
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

`basedOn.skinAnalysis` is kept for compatibility and is always `false`.

### Without a skin profile (`200`)

```json
{
  "success": true,
  "message": "Recommendations retrieved successfully",
  "data": {
    "items": [],
    "basedOn": { "skinProfile": false, "skinAnalysis": false },
    "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
  }
}
```

---

## 6. Security

- The `authenticate` middleware is required.
- The profile is always loaded for the token's user, so no other user's data is used or returned.
- Each item contains only `product`, `score` and `reasons`. Internal scoring inputs are not exposed: raw points, product targeting ids, featured flag, purchase count, and anything from product intelligence (review state, notes, admin priority).

---

## 7. Errors

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 422 | `VALIDATION_ERROR` | Invalid `page` / `limit` / `category` / `brand` |
