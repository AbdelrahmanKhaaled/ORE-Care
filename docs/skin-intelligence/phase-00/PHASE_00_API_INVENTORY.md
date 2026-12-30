# Phase 00: API Inventory and Gap Analysis

Labels: **[V]** verified in code, **[P]** proposed. Proposed paths follow existing conventions but are not final until approved in their phase.

---

## 1. Conventions [V]

| Topic | Convention |
|---|---|
| Base paths | Every router is mounted under the configured prefix (such as `/api/v1`) **and** `/api` |
| Auth | `Authorization: Bearer <access token>`. A route is public or requires sign-in; there is no optional mode |
| Success | `{ "success": true, "message": "...", "data": ... }` |
| Error | `{ "success": false, "message", "code", "error": { "code", "message", "details" } }`, plus `errors[]` for validation |
| Validation failure | `422 VALIDATION_ERROR` |
| Lists | `data: { items, pagination: { page, limit, total, totalPages } }` |
| Another user's resource | `404`, so its existence is not revealed |
| Bilingual data | Paired fields such as `nameAr` and `nameEn` |
| Idempotent creation | `Idempotency-Key` header with a UUID; used by orders, cancellations, returns and refunds |
| Naming | kebab-case, plural resources |

---

## 2. Existing endpoints [V]

### Skin profile and analysis

| Method and path | Auth | Input | Result | Errors |
|---|---|---|---|---|
| GET `/skin-profile/skin-types`, `/concerns` | Public | none | `[{ id, code, name, description, iconUrl }]` | |
| GET `/skin-profile/goals` | Public | none | `[{ id, code, name }]` | |
| GET `/skin-profile` | Customer | none | Profile, or `exists: false` with empty fields | 401 |
| POST `/skin-profile` | Customer | `skinTypeId`, `concernIds` (max 10), `beautyGoalIds` (max 10), `ageRange`, `productPreference` | 201 profile | 400, 401, 409, 422 |
| PATCH `/skin-profile` | Customer | Any of the above, at least one | Profile | 400, 401, 404, 422 |
| DELETE `/skin-profile` | Customer | none | Message | 401, 404 |
| POST `/skin-analysis` | Customer | Optional `imageUrl` | 201 analysis; status may be `FAILED` | 400 (no profile), 401, 409, 422 |
| GET `/skin-analysis` | Customer | `page`, `limit` (max 100) | Paginated history | 401, 422 |
| GET, DELETE `/skin-analysis/:id` | Owner | none | Analysis, or message | 401, 404, 422 |

The analysis `result` contains `skinType`, `concerns`, `confidenceScore`, `metrics[]`, `headlineGoal`, `summary` and `recommendations: []`. All values come from the mock.

`docs/api/skin-analysis.md` is out of date: it does not list the DELETE route or say that `imageUrl` is optional.

### Recommendations and catalogue

| Method and path | Auth | Input | Notes |
|---|---|---|---|
| GET `/recommendations` | Customer | `page`, `limit` (max 50), `category`, `brand` | `items: [{ product, score, reasons[] }]`, `basedOn`, `pagination`. Empty without a profile |
| GET `/catalog/products` | Public | `page`, `limit` (max 100), `search`, `category`, `brand`, `sort` | `sort=popularity` uses the dead counter |
| GET `/catalog/products/:slug` | Public | none | Includes `skinTypes`, `skinConcerns`, `beautyGoals`, `howToUse`, `ingredients` |
| GET `/products/best-sellers`, `/products/flash-deals` | Public | `page`, `limit` | Best sellers use real sales |
| GET `/products/:productId/reviews`, `/rating-summary` | Public | | |

### Customer activity (all require sign-in)

| Area | Endpoints |
|---|---|
| Cart | GET `/cart`; POST `/cart/items`; PATCH, DELETE `/cart/items/:id`; DELETE `/cart/clear`; POST, DELETE `/cart/coupon` |
| Wishlist | GET `/wishlist`; POST `/wishlist/items`; DELETE `/wishlist/items/:productId` |
| Reviews | GET `/reviews/me`; POST `/reviews/products/:productId`; PATCH, DELETE `/reviews/:id` |
| Orders | GET `/orders`; POST `/orders/:id/reorder`; POST `/orders/:id/review` |
| Notifications | GET `/notifications` (has type `ROUTINE`); POST, DELETE `/notifications/device-token` |

### Admin

| Method and path | Permission | Notes |
|---|---|---|
| GET `/admin/products`, `/admin/products/:id` | `PRODUCTS_VIEW` | No completeness or intelligence filter |
| PATCH `/admin/products/:id` | `PRODUCTS_UPDATE` | Strict body: unknown fields return 422 |
| GET `/admin/users/:id` | `USERS_VIEW` | Includes the skin profile summary |
| GET `/admin/analytics` | `ANALYTICS_VIEW` | Includes skin statistics |
| GET, PATCH `/admin/settings/shipping` | `SETTINGS_VIEW`, `SETTINGS_UPDATE` | Pattern for new settings |

---

## 3. Gap analysis [P]

| Need | Decision | Proposal | Phase |
|---|---|---|---|
| Questionnaire options | **Extend** | Add `nameAr`, `nameEn`, `descriptionAr`, `descriptionEn`; keep `name` | 01 |
| Questionnaire definition | **New** | GET `/skin-profile/questionnaire`: steps, options and limits in one bilingual response | 02 |
| Submit answers, read, update | **Extend** | New optional fields on the existing POST, GET and PATCH | 02 |
| Owned products | **New** | GET, POST, DELETE `/skin-profile/owned-products` | 02 |
| Skin analysis | **Keep** | Same endpoint; the mock is replaced by a rule-based summary | 02 |
| Generate a routine | **New** | POST `/routines`, with `Idempotency-Key` | 03 |
| Current and past routines | **New** | GET `/routines/current`, `/routines`, `/routines/:id` | 03 |
| Times, reminders, name | **New** | PATCH `/routines/:id` | 03 |
| Alternatives, swap | **New** | GET `/routines/:id/steps/:stepId/alternatives`; PATCH `/routines/:id/steps/:stepId` | 03 |
| Delete | **New** | DELETE `/routines/:id` | 03 |
| Add routine to cart | **New** | POST `/routines/:id/cart` with chosen step ids; uses the cart service's `addLines`, as reorder does | 03 |
| Recommended For You | **Keep and extend** | GET `/recommendations`: same shape, better ranking, plus `reasonCodes[]` | 04 |
| Home sections | **New** | GET `/recommendations/sections` | 04 |
| Similar, complementary, bought together | **New** | GET `/products/:productId/similar`, `/complementary`, `/bought-together`; public | 04 |
| Buy again, recently viewed | **New** | GET `/recommendations/buy-again`, `/recently-viewed` | 04 |
| Clear history, turn off personalization | **New** | DELETE `/recommendations/history`; PATCH `/recommendations/preferences` | 04 |
| Interaction tracking | **New** | POST `/recommendations/events` | 04 |
| Admin intelligence | **New** | GET, PUT `/admin/products/:id/intelligence`; POST `/admin/products/intelligence/bulk` | 01 |
| Admin taxonomies, ingredients, rules, templates | **New** | `/admin/skin-intelligence/*` | 01 |
| Routine preview | **New** | POST `/admin/skin-intelligence/routine-preview`; stores nothing | 03 |
| Recommendation settings | **New** | GET, PATCH `/admin/settings/recommendations` | 04 |

Intelligence needs its own admin endpoint. The product PATCH rejects unknown fields and is sent whole by the current form, so mixing them would let an old form overwrite safety data.

---

## 4. Proposed contracts [P]

### Generate a routine

```http
POST /routines
Idempotency-Key: <uuid>

{ "useOwnedProducts": true }
```

```json
{
  "id": "…",
  "status": "PARTIAL",
  "createdAt": "…",
  "estimatedCost": 185.0,
  "currency": "SAR",
  "budget": { "amount": 200.0, "met": true },
  "periods": [
    {
      "period": "MORNING",
      "time": "07:30",
      "steps": [
        {
          "id": "…", "order": 1, "stepType": "CLEANSER", "status": "SELECTED",
          "product": { "id": "…", "nameAr": "…", "nameEn": "…", "price": 60.0, "inStock": true },
          "frequency": "DAILY",
          "instructionsAr": "…", "instructionsEn": "…",
          "reasons": [{ "code": "MATCHES_SKIN_TYPE", "textAr": "…", "textEn": "…" }],
          "warnings": [],
          "hasAlternatives": true
        },
        { "id": "…", "order": 4, "stepType": "SUNSCREEN", "status": "UNAVAILABLE",
          "product": null, "unavailableReason": "NO_SUITABLE_PRODUCT" }
      ]
    }
  ]
}
```

- `status` is `COMPLETE`, `PARTIAL` or `EMPTY`. A partial routine is a success, not an error.
- `UNAVAILABLE` steps are always listed, so a missing sunscreen is visible to the customer.
- There is no skin score, defect rating or match percentage.
- The existing enum value is `NIGHT`. The API keeps it and the app labels it "Evening".

| Status | Case |
|---|---|
| 400 | No skin profile |
| 409 | Same key with different input, or generation already running |
| 422 | Invalid input |
| 429 | Too many generations |

### Send interactions

```http
POST /recommendations/events

{ "events": [
  { "type": "PRODUCT_VIEW", "productId": "…", "source": "SEARCH", "occurredAt": "…" },
  { "type": "SECTION_CLICK", "productId": "…", "section": "SIMILAR", "occurredAt": "…" }
] }
```

- Types: `PRODUCT_VIEW`, `SECTION_IMPRESSION`, `SECTION_CLICK`, `NOT_INTERESTED`, `UNDO_NOT_INTERESTED`.
- Returns `202` with `{ accepted, ignored }`. Failures must never block the app.
- Maximum 50 events a batch. Unknown products are ignored.
- **No events for cart, wishlist, purchase or rating.** The server already has them.
- Search text is never sent. `source: "SEARCH"` is enough.

---

## 5. Guests [P]

Add an `optionalAuthenticate` middleware beside the existing one:

| Header | Result |
|---|---|
| None | Guest |
| Valid token | Customer |
| Invalid or expired token | 401, so the app refreshes instead of silently becoming a guest |

- Product-level sections are public.
- Guests keep recently viewed products on the device. They may pass up to 10 product ids to `/recommendations/sections` for more relevant results; the server does not store them.
- Guest impressions and clicks only increase daily counters.
- After sign-in, the app may upload up to 20 recent views once.

This avoids storing guest identifiers or merging guest records.

---

## 6. Compatibility rules

1. No existing field is removed, renamed or changed in type.
2. `GET /recommendations` still requires sign-in, and `score` and `reasons` stay. `basedOn` may gain keys.
3. **One visible change needs approval (D2).** Ignoring mock analyses will change the ranking and set `basedOn.skinAnalysis` to false.
4. How `metrics` and `confidenceScore` are retired depends on the mobile app (D1). The keys stay present in every option.
5. Fixing `sort=popularity` would change the order customers see today, so it needs approval (D9).

---

## 7. Mobile rules

- The app shows backend results and never calculates scores, substitutes products or fills missing steps.
- It must show warnings and unavailable steps.
- It sends view events in batches and only when the product page is actually visible.
- Local notifications are not needed; reminders come from the backend with type `ROUTINE`.
