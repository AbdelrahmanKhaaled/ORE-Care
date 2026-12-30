# Phase 04 — API contracts

For the web and mobile teams. Examples are real answers of the isolated QA API with made-up products; some are shortened.

- Base path `/api/v1` (also `/api`). JSON only.
- Success: `{ "success": true, "message", "data" }`. Error: `{ "success": false, "message", "code", "error": { "code", "message", "details"? }, "errors"? }`. A 409 or 403 can have `error.details.reason`.
- The customer always comes from the token. No endpoint accepts a customer ID.
- Texts come in both languages. Show them as they are and do not build your own from codes.
- Accept codes and sections you do not know, and ignore them. More can be added.

## 1. Overview

| Method and path | Access | While not released |
|---|---|---|
| `GET /features` | Public | Works |
| `GET /recommendations/home` | Guest or customer | General sections |
| `GET /recommendations/products/:productId` | Guest or customer | General sections |
| `GET /recommendations/sections/:section` | Guest or customer | General sections |
| `POST /recommendations/events` | Guest or customer | 403 |
| `PUT /recommendations/feedback/:productId` | Customer | 403 |
| `DELETE /recommendations/feedback/:productId` | Customer | Works |
| `DELETE /recommendations/history` | Customer | Works |
| `GET /recommendations` | Customer | Works as before (§6) |
| `/admin/recommendations/*`, `GET /admin/skin-routine/coverage` | Permission (§7) | Works |

All are new, except `GET /recommendations`. **Guest or customer:** without a token the answer is for a guest. A token that is sent but not valid answers 401.

## 2. What is released

`GET /features`

```json
{ "skinRoutine": false, "personalizedRecommendations": false }
```

Show an entry point only when its value is `true`. If the request fails, treat both as `false`. The API refuses calls to a feature that is off with **403**, `error.details.reason: "FEATURE_NOT_AVAILABLE"`.

## 3. Sections

| Request | Sections, in this order |
|---|---|
| `GET /recommendations/home?limit=` | `FOR_YOU`, `COMPLETE_ROUTINE`, `RECENTLY_VIEWED`, `BUY_AGAIN`, `POPULAR` |
| `GET /recommendations/products/:productId?limit=` | `SIMILAR`, `COMPLEMENTARY`, `BOUGHT_TOGETHER`, `ALSO_LIKE` |
| `GET /recommendations/sections/:section?productId=&limit=` | Any one of these, or `ROUTINE_PRODUCTS`. `productId` is needed for the four product sections |

`limit` is 1 to 20 products per section; without it the dashboard setting applies (8). There are no pages. Answers are always **200**, also with no section at all.

```json
{
  "personalization": "SIGN_IN",
  "sections": [
    {
      "section": "FOR_YOU",
      "contextId": "AQBrM9xrAaLClQOycnui4akq-BsPVwGiwpTz53R0…",
      "titleEn": "New in our store",
      "titleAr": "جديد في متجرنا",
      "personalized": false,
      "basis": "NEWEST",
      "note": null,
      "items": [
        {
          "product": {
            "id": "01a2c294-f3e7-7474-a87c-468465c9caff",
            "name": "Synthetic Night Drops", "nameAr": "قطرات ليلية تجريبية", "nameEn": "Synthetic Night Drops",
            "slug": "synthetic-4", "sku": "QA-ROUTINE-4", "barcode": null, "shortDescription": null,
            "price": 100, "regularPrice": 100, "salePrice": null, "compareAtPrice": null, "onSale": false, "currency": "SAR",
            "sizeValue": null, "sizeUnit": null, "inStock": true, "availableQuantity": 99,
            "ratingAvg": 0, "ratingCount": 0, "isFeatured": false, "brand": null, "categories": [], "primaryImage": null
          },
          "reasons": [{ "code": "NEW", "textEn": "New in our store", "textAr": "جديد في متجرنا" }]
        }
      ]
    }
  ],
  "omitted": [
    { "section": "COMPLETE_ROUTINE", "reason": "SIGN_IN_REQUIRED" },
    { "section": "POPULAR", "reason": "NOT_ENOUGH_DATA" }
  ]
}
```

| Field | Meaning |
|---|---|
| `personalization` | `ON`, `OFF` (permission missing), `SIGN_IN` or `NOT_AVAILABLE` (not released) |
| `titleEn`, `titleAr` | Always use these. `FOR_YOU` can be a substitute with another title |
| `personalized` | `true` only when chosen for this customer. Never call other sections personal |
| `basis` | `PERSONAL`, `OWN_HISTORY`, `OWN_ROUTINE`, `PRODUCT`, `SALES`, `FEATURED`, `NEWEST` |
| `note` | null or `{ code, textEn, textAr }`. **Must be shown** with the section: `NOT_A_COMPATIBILITY_CHECK`, `NOT_MEDICAL_ADVICE` |
| `items[].product` | The same object as in the product list |
| `items[].reasons` | One or more. `SIMILAR` can have an empty list |
| `items[].isOwned` | Only in routine sections |
| `omitted[].reason` | `SECTION_DISABLED`, `FEATURE_NOT_AVAILABLE`, `SIGN_IN_REQUIRED`, `PERSONALIZATION_OFF`, `NOT_ENOUGH_DATA`. For information; show nothing |

Errors: 404 product not found or not on sale, 422 unknown section or limit.

No score, answer, allergy or activity is ever returned.

## 4. Events

`POST /recommendations/events` with 1 to 50 events:

```json
{ "events": [
  { "type": "PRODUCT_VIEW", "productId": "…", "source": "SEARCH", "occurredAt": "2026-12-29T15:00:00Z" },
  { "type": "IMPRESSION", "contextId": "…" },
  { "type": "CLICK", "contextId": "…", "productId": "…" }
] }
```

**202** `{ "received": 2, "stored": 1 }`

| Event | Send when | Fields |
|---|---|---|
| `PRODUCT_VIEW` | A product page was opened **and** `personalization` is `ON` | `source` `SEARCH` or `OTHER` (default), when opened from search results. `occurredAt` optional, at most 24 hours old |
| `IMPRESSION` | A section became visible | `contextId` of the section |
| `CLICK` | A product of a section was opened | `contextId` and one of its products |

- Repeating is safe. `stored` is lower when something was already known, not allowed or not valid. That is not an error.
- A `contextId` works for the same viewer for 24 hours. Do not save it longer.
- **Not accepted, answers 422:** purchases, carts, wishlists, ratings, search words, or any other field. The server knows purchases, carts, wishlists and ratings itself.
- More than 60 requests a minute: 429 with `error.details.retryAfterSeconds`. Collect events and never show an error to the customer.

## 5. Customer control

| Request | Answer | Errors |
|---|---|---|
| `PUT /recommendations/feedback/:productId` | `{ "productId", "notInterested": true }` | 409 `PERSONALIZATION_NOT_ALLOWED`: permission is missing or older than the current notice. 404 |
| `DELETE /recommendations/feedback/:productId` | `{ "productId", "notInterested": false }` | |
| `DELETE /recommendations/history` | `{ "message" }`. Deletes views, clicks and "not interested" | |

**Permission** uses the endpoints of Phase 02: `GET` and `PUT /skin-profile/privacy`.

- The notice has a new version, `draft-2026-12-b`, which also names activity in the store.
- When `personalization.noticeVersion` differs from `currentNoticeVersion`, show the notice again. Until the customer agrees, only the profile is used.
- Agreeing to an old version answers 409 `NOTICE_CHANGED`. Load the notice again.
- Withdrawing (`granted: false`) also deletes the recorded activity.

`DELETE /skin-profile/data` and deleting the account remove it as well.

## 6. Changes to existing endpoints

| Endpoint | Change |
|---|---|
| `GET /recommendations` | Same request and response. Now returns only products that pass every personal safety check, so it is empty more often. `score` stays; **do not show it** |
| `POST /routines/:id/cart` | New optional fields `scope`: `ALL` (default) or `REQUIRED`, and `includeOwned`: `true` to buy again, only together with `stepIds` (otherwise 422) |
| All `/routines` requests except `DELETE /routines/:id` | 403 `FEATURE_NOT_AVAILABLE` while the routine is not released |
| Product list with `sort=popularity` | Same shape. The order now follows completed sales. `GET /products/best-sellers` is unchanged: it always counted orders itself |
| `GET /skin-profile/questionnaire` | `notice.version` is `draft-2026-12-b`, with new text |

No existing field was removed, renamed or given another type.

## 7. Dashboard

| Method and path | Permission |
|---|---|
| `GET /admin/recommendations/settings` | View Settings |
| `PUT /admin/recommendations/settings` | Update Settings |
| `GET /admin/recommendations/status` | View Settings |
| `POST /admin/recommendations/refresh` | Update Settings |
| `POST /admin/recommendations/preview` | View Settings |
| `GET /admin/skin-routine/coverage` | `PRODUCTS_VIEW` |

### Settings

`GET` answers `{ version, config, defaults, limits: { maxPriorityWeight }, updatedAt, updatedBy }`. `version` is 0 and `updatedAt` null before the first save.

`PUT` sends `{ "expectedVersion": 0, "config": … }` with the **complete** config:

```json
{
  "sections": { "FOR_YOU": true, "COMPLETE_ROUTINE": true, "ROUTINE_PRODUCTS": true, "RECENTLY_VIEWED": true, "BUY_AGAIN": true,
                "POPULAR": true, "SIMILAR": true, "COMPLEMENTARY": true, "BOUGHT_TOGETHER": true, "ALSO_LIKE": true },
  "weights": { "profile": 35, "similarity": 25, "behaviour": 20, "popularity": 10, "priority": 10 },
  "eventPoints": { "view": 1, "repeatedView": 3, "search": 2, "wishlist": 6, "cart": 7, "positiveRating": 5, "purchase": 10 },
  "halfLifeDays": { "browsing": 14, "intent": 30, "purchase": 120 },
  "notInterestedDays": 180,
  "popularityWindowDays": 90,
  "boughtTogether": { "minOrders": 5, "minCustomers": 3, "minLift": 1.2 },
  "limits": { "candidates": 300, "itemsPerSection": 8 },
  "retention": { "days": 180, "deleteExpired": false }
}
```

| Field | Allowed |
|---|---|
| `weights` | Whole numbers, together 100. `priority` 0–10, `popularity` at least 1 |
| `eventPoints` | 0–20. `repeatedView` not below `view` |
| `halfLifeDays` | `browsing` 1–90, `intent` 1–180, `purchase` 7–730 |
| `notInterestedDays`, `popularityWindowDays` | 1–365, 7–365 |
| `boughtTogether` | `minOrders` and `minCustomers` 2–1000, `minLift` 1–100 |
| `limits` | `candidates` 50–500, `itemsPerSection` 4–20 |
| `retention.days` | 30–730 |

409 `STALE_VERSION` when someone else saved first. 422 for invalid values or unknown fields. Every save is in the audit log with the old and new values.

### Trial run

`POST …/preview` with `{ "config"?, "profile": null | { … }, "activity": { "viewed": [], "wishlisted": [], "purchased": [], "notInterested": [] } }`. Up to 20 product IDs per list. `profile` has the fields of the [routine trial run](../phase-03/PHASE_03_API_CONTRACTS.md#8-dashboard). There is no field for a real customer, and nothing is saved.

The answer has `weights`, `result` (title, `basis`, `personalized`, items with reasons; or null), `candidates` with `score` and `signals`, and `excluded` with reason codes. Both lists hold at most 30 products; `candidateCount` and `excludedCount` give the full numbers.

### Status and refresh

`GET …/status`: `released`; `refresh` (`lastRefreshAt`, `running`, `nextRunAt`, `lastError`, `productsWithTotals`, `boughtTogetherPairs`); `usage` per section for 30 days: `impressions`, `clicks`, `cartAdds`, `purchases`. Totals only, no customers.

`POST …/refresh` asks for a run now. 409 `ALREADY_RUNNING` during a run.

### Routine coverage

`steps[]`: `code`, `nameEn`, `nameAr`, `isCore`, `classified`, `ready`, `readyInStock`, `sensitiveSkin`, `generalCare`, `skinTypes[] { id, ready }`. `skinTypes[]`: names and `missingCoreSteps`. `combinations`: `checked`, `confirmed`, `withWarning`, `blocked`, `noRule`. `truncated` when only a part was counted.

## 8. Mobile app

The mobile source is not in this repository. **Nothing was tested on a device.**

### Needed before the backend is deployed

From Phase 02, unchanged: the app must accept `null` for `skinType`, `ageRange`, `productPreference` and `confidenceScore`, and an empty `metrics`. See [Phase 03 API contracts, mobile app](../phase-03/PHASE_03_API_CONTRACTS.md#10-mobile-app).

New in Phase 04, for apps already installed:

- `GET /recommendations` can be empty more often. The app must show an empty state or hide the block.
- An app that sends a fixed notice version when the customer agrees will get 409. Read the version from `GET /skin-profile/questionnaire`.

### To add the features

1. Ask `GET /features` at start and when the app returns to the front.
2. **Recommendations:** show sections from `/home` and `/products/:id` with their own titles and notes. Hide a block without sections.
3. Send events in groups. Send product views only while `personalization` is `ON`, and keep none on the device when it is not.
4. Offer "Not interested", "Delete my viewing history" and withdrawal of the permission.
5. **Routine** (Phase 03): add the endpoints under `/routines`, and handle 403 `FEATURE_NOT_AVAILABLE`.
6. Support Arabic, right to left.
7. Never show a score, a percentage, or words such as "AI", "safe" or "treats".

### To test

Guest; new customer; permission given, withdrawn and outdated; no connection; expired token; empty sections; both languages; both features off; an old app version against the new backend.
