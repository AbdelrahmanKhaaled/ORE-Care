# ORÈ CARE — Recommendations Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented (Rule-based)  
**Date:** 2026-09-28  
**Base Path:** `/api/recommendations` (also mounted under `/api/v1/recommendations`)  
**Security:** Bearer JWT access token required  

---

## 1. Overview

This module returns personalized, ranked product recommendations. Each item includes a match score and the reasons behind it.

It uses a **rule-based scoring engine**, with no AI, machine learning or external APIs. The engine sits behind the `RecommendationProvider` interface, so an AI provider can replace it later without changing the service, routes or response shape:

```ts
createRecommendationsModule({ database, provider: myAiProvider });
```

Recommendations are computed on demand and are **not persisted**. `AiRecommendation` exists in the schema but is not written to. No schema or migration changes were made.

### Models used

| Model | Usage |
|---|---|
| `User` | Authenticated requester |
| `SkinProfile` → `SkinQuestionnaireResponse` | Skin type, concerns and beauty goals |
| `AiAnalysisSession` | Latest `COMPLETED` session; detected skin type and concerns are read from `rawOutput.result` |
| `AiAnalysisMetric` | Metric scores of that session |
| `Product` | Candidates (`status = ACTIVE`, `deletedAt = null`) plus rating, featured flag and purchase count for tie-breaks |
| `ProductSkinType`, `ProductSkinConcern`, `ProductBeautyGoal` | Product targeting metadata used for matching |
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
2. Load the user's skin profile. If there is **no profile**, return an empty `items` list.
3. Load the user's latest `COMPLETED` skin analysis, if one exists. Pending and failed sessions are ignored.
4. Fetch candidate products. A candidate must meet all of these:
   - `ACTIVE` and not soft-deleted
   - linked to at least one of the target skin types, concerns or goals
   - matches the optional category and brand filters

   At most 500 candidates are loaded per request.
5. Score and rank the candidates with the engine, then paginate.

---

## 4. Scoring Rules (`recommendation.engine.ts`)

### Inputs

- **Primary skin type.** The skin type detected by the latest analysis, or the profile's skin type if there is no analysis.
- **Secondary skin type.** The profile's skin type, used only when the analysis detected a different one.
- **Concerns.** Profile concerns combined with concerns detected by the analysis.
- **Goals.** Profile beauty goals.
- **Weak metrics.** Analysis metrics scoring below 60. Each one maps to the beauty goal that addresses it:

| Metric | Beauty goal code |
|---|---|
| HYDRATION | HYDRATION |
| BRIGHTNESS | BRIGHTENING |
| PORES | OIL_CONTROL |
| SENSITIVITY | SOOTHING |
| TEXTURE | SKIN_REPAIR |

### Points

| Rule | Points | Max counted |
|---|---|---|
| Matches primary skin type | +30 | 1 |
| Matches secondary skin type | +15 | 1 |
| Matches a concern (profile *or* analysis) | +20 | 3 concerns |
| Matches a concern in profile *and* analysis | +25 | (within the 3) |
| Matches a profile beauty goal | +15 | 2 goals |
| Has the goal for a weak metric | +10 | 2 metrics |

### Normalisation and ranking

- **Score.** `score = round(rawPoints / bestPossiblePointsForThisUser × 100)`, clamped to 1–100. A product matching everything the user cares about scores 100.
- **Zero matches.** Products that match no rule are excluded.
- **Order.** Sorted by score, then featured flag, then rating, then purchase count, then name.
- **Reasons.** Every matched rule adds one reason, for example:
  - `Matches oily skin`
  - `Matches your dry skin detected by skin analysis`
  - `Also suits the oily skin in your profile`
  - `Targets acne concern`
  - `Targets acne concern (confirmed by skin analysis)`
  - `Targets dryness detected by skin analysis`
  - `Supports your hydration goal`
  - `Helps improve hydration based on your skin analysis`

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
    "basedOn": { "skinProfile": true, "skinAnalysis": true },
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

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
- The profile and analysis are always loaded for the token's user, so no other user's data is used or returned.
- Each item contains only `product`, `score` and `reasons`. Internal scoring inputs are not exposed: raw points, product targeting ids, featured flag, purchase count, analysis ids and metric values.

---

## 7. Errors

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 422 | `VALIDATION_ERROR` | Invalid `page` / `limit` / `category` / `brand` |
