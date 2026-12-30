# Phase 02 — API contracts

For the web and mobile teams. Examples are real responses of the isolated QA API, with synthetic data; long lists are shortened.

- Base path `/api/v1` (also `/api`). JSON only.
- Success: `{ "success": true, "message": "…", "data": … }`.
- Error: `{ "success": false, "message": "…", "code": "…", "error": { "code", "message", "details"? }, "errors"? }`. `errors` (422 only) is `[{ "path", "message" }]`.
- "Customer" means a Bearer access token. All customer endpoints act on the token's user; none accepts a user id.

## 1. Overview

| Method and path | Access | Status |
|---|---|---|
| `GET /skin-profile/questionnaire` | Public | New |
| `GET /skin-profile/questionnaire/versions/:version` | Public | New |
| `GET /skin-profile/ingredients?search=` | Public | New |
| `GET /skin-profile/details` | Customer | New |
| `PUT /skin-profile/answers` | Customer | New |
| `DELETE /skin-profile/data` | Customer | New |
| `GET /skin-profile/owned-products` | Customer | New |
| `GET /skin-profile/owned-products/suggestions` | Customer | New |
| `PUT /skin-profile/owned-products/:productId` | Customer | New |
| `DELETE /skin-profile/owned-products/:productId` | Customer | New |
| `GET /skin-profile/privacy`, `PUT /skin-profile/privacy` | Customer | New |
| `GET`, `POST`, `PATCH`, `DELETE /skin-profile` | Customer | Kept; some values can now be null (§8) |
| `GET /skin-profile/skin-types`, `/concerns`, `/goals` | Public | Unchanged |
| `POST /skin-analysis`, `GET /skin-analysis`, `GET /skin-analysis/:id`, `DELETE /skin-analysis/:id` | Customer | Kept; result values changed (§6) |
| `GET /recommendations` | Customer | Kept; new conditions (§7) |
| `/admin/skin-questionnaire/*` | Admin permission | New (§9) |
| `GET /admin/users/:id/skin-profile` | `SKIN_PROFILES_VIEW` | New (§10) |
| `GET /admin/users/:id` | `USERS_VIEW` | `skinProfile` is now always null (§10) |
| `PATCH` ingredients, ingredient groups, routine steps, taxonomies | As in Phase 01 | `expectedVersion` now required (§11) |

## 2. Questionnaire

### `GET /skin-profile/questionnaire`

Returns the published version. Render it as received: order, wording, options and conditions can change without an app release.

```json
{
  "version": 1,
  "publishedAt": "2026-12-29T10:56:51.483Z",
  "notice": { "version": "draft-2026-12", "textEn": "This assessment uses only the answers you give. …", "textAr": "يعتمد هذا التقييم على إجاباتك فقط. …" },
  "screens": [
    {
      "key": "currentRoutine",
      "titleEn": "Your routine today", "titleAr": "روتينك الحالي",
      "descriptionEn": null, "descriptionAr": null,
      "questions": [
        {
          "key": "ownedProducts", "type": "OWNED_PRODUCTS", "required": false,
          "titleEn": "Products you already own", "titleAr": "منتجات تملكها بالفعل",
          "descriptionEn": "Optional. …", "descriptionAr": "اختياري. …",
          "visibleWhen": { "question": "currentRoutine", "in": ["BASIC", "REGULAR"] },
          "options": [], "maxSelections": null, "min": null, "max": null, "currency": null
        }
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `type` | `SINGLE_SELECT`, `MULTI_SELECT`, `ALLERGIES`, `OWNED_PRODUCTS`, `NUMBER`, `TIME`, `TIMEZONE` |
| `options[].value` | What to submit: a UUID for managed options, otherwise the code |
| `options[].exclusive` | Cannot be combined with other options |
| `options[].adultsOnly` | Hide when the customer is under 18 |
| `visibleWhen` | Null, or show only when an earlier answer has one of the codes in `in` |
| `maxSelections`, `min`, `max`, `currency` | Limits; null when they do not apply |

`ownedProducts` is not submitted with the answers. It uses its own endpoints (§5).

### `GET /skin-profile/questionnaire/versions/:version`

Same shape, for an earlier published version. `404` when it does not exist, `422` when `version` is not a positive integer.

### `GET /skin-profile/ingredients?search=`

At least 2 characters (otherwise `422`), at most 20 results. Searches English and Arabic names and aliases of active ingredients.

```json
{ "items": [{ "id": "uuid", "nameEn": "…", "nameAr": "…" }] }
```

## 3. Profile

### `GET /skin-profile/details`

Always `200`. Without a profile: `exists: false`, `version: 0`, and null `answers` and `statuses`.

```json
{
  "exists": true,
  "version": 1,
  "questionnaireVersion": 1,
  "currentQuestionnaireVersion": 1,
  "provenance": "QUESTIONNAIRE",
  "completion": { "status": "COMPLETE", "missing": [] },
  "age": { "range": "AGE_25_35", "source": "ANSWER" },
  "carePath": "STANDARD",
  "answers": {
    "ageRange": "AGE_25_35", "skinType": "NOT_SURE", "sensitivity": "MODERATE",
    "concerns": ["01a2c1ad-f907-74f7-83fd-b61203760047"], "goals": null,
    "allergies": { "selection": ["OTHER"], "ingredients": [] },
    "currentRoutine": null, "routineComplexity": null, "textures": ["GEL"],
    "fragrance": null, "productPreference": null,
    "budget": { "amount": 250.5, "currency": "SAR" },
    "morningTime": null, "eveningTime": null, "timezone": null
  },
  "statuses": { "ageRange": "SELECTED", "skinType": "UNKNOWN", "goals": "NOT_ANSWERED", "allergies": "SELECTED" },
  "notices": [{ "code": "SKIN_TYPE_UNKNOWN", "textEn": "You are not sure of your skin type. …", "textAr": "…" }],
  "submittedAt": "2026-12-29T12:03:38.341Z",
  "createdAt": "2026-12-29T12:03:38.346Z",
  "updatedAt": "2026-12-29T12:03:38.346Z"
}
```

| Field | Values |
|---|---|
| `provenance` | `QUESTIONNAIRE`, `EARLIER_FORM` (saved by an older client), null |
| `completion.status` | `NOT_STARTED`, `INCOMPLETE`, `COMPLETE` |
| `age.source` | `DATE_OF_BIRTH` (from the account; wins), `ANSWER`, null |
| `carePath` | `STANDARD`, `GENERAL_CARE` (under 18, or age unknown) |
| `statuses.*` | `NOT_ANSWERED`, `UNKNOWN` (customer is not sure), `NONE`, `NO_PREFERENCE`, `SELECTED` |

Never treat `NOT_ANSWERED` or `UNKNOWN` as "none". For allergies this is a safety rule.

Use `submittedAt` to tell when the answers changed. `updatedAt` also moves when an analysis is created.

### `PUT /skin-profile/answers`

```json
{
  "questionnaireVersion": 1,
  "expectedProfileVersion": 0,
  "noticeVersion": "draft-2026-12",
  "answers": {
    "ageRange": "AGE_25_35",
    "skinType": "NOT_SURE",
    "sensitivity": "MODERATE",
    "concerns": ["uuid"],
    "allergies": { "selection": ["KNOWN"], "ingredientIds": ["uuid"] },
    "budget": 250.5
  }
}
```

- **Left out** keeps the stored answer. **`null`** clears an optional answer. A partial update never erases anything else.
- The merged result must answer all required questions.
- `expectedProfileVersion` is `version` from `/details` (0 when there is no profile).
- Unknown fields and free text are refused.

| Answer | Accepted values | Clear with null |
|---|---|---|
| `ageRange` | `UNDER_18`, `AGE_18_25`, `AGE_25_35`, `AGE_35_PLUS`. Ignored when the account has a date of birth | No |
| `skinType` | Active skin type UUID, or `NOT_SURE` | No |
| `sensitivity` | `LOW`, `MODERATE`, `HIGH`, `NOT_SURE` | No |
| `concerns` | `["NONE"]`, or 1–10 different UUIDs | No |
| `goals` | 0–10 different UUIDs | Yes |
| `allergies.selection` | `NONE` alone, `NOT_SURE` alone, or `KNOWN` and/or `OTHER` | No |
| `allergies.ingredientIds` | 1–30 different UUIDs with `KNOWN`, otherwise empty | — |
| `currentRoutine` | `NONE`, `BASIC`, `REGULAR` | Yes |
| `routineComplexity` | `BASIC`, `COMPLETE`, `NO_PREFERENCE` | Yes |
| `textures` | `NO_PREFERENCE` alone, or `GEL`, `LOTION`, `CREAM` | Yes |
| `fragrance` | `FRAGRANCE_FREE`, `LIGHT_FRAGRANCE`, `NO_PREFERENCE` | Yes |
| `productPreference` | `NATURAL`, `PREMIUM`, `SIMPLE_ROUTINE`, `NO_PREFERENCE` | Yes |
| `budget` | Number from 1 to 100,000 with up to 2 decimals | Yes |
| `morningTime`, `eveningTime` | `HH:mm`, 24 hours | Yes |
| `timezone` | IANA name, for example `Asia/Riyadh` | Yes |

`200` returns the same body as `/details`.

| Status | When | Client action |
|---|---|---|
| 400 | A selected option or ingredient does not exist or is inactive (`details.invalidIds`) | Reload the questionnaire |
| 404 | Unknown `questionnaireVersion` | Reload the questionnaire |
| 409 `STALE_VERSION` | The profile changed on another device | Reload `/details`, keep the customer's input, ask them to check and save again |
| 409 `NOTICE_CHANGED` | `noticeVersion` is not current | Show the new notice, then save again |
| 422 | Missing, invalid or no longer offered answers; path such as `answers.allergies` | Show the message next to the question |

The reason is in `error.details.reason`:

```json
{ "success": false, "code": "CONFLICT", "message": "Your skin profile was changed somewhere else. Reload it and try again.",
  "error": { "code": "CONFLICT", "message": "…", "details": { "reason": "STALE_VERSION" } } }
```

An ingredient that is already a declared allergy can be sent again after an administrator switches it off. Nobody can newly select it.

## 4. Privacy and deletion

### `GET /skin-profile/privacy` and `PUT /skin-profile/privacy`

```json
{ "personalization": { "status": "GRANTED", "noticeVersion": "draft-2026-12", "decidedAt": "2026-12-29T12:03:38.446Z" },
  "currentNoticeVersion": "draft-2026-12" }
```

`PUT` body: `{ "granted": true, "noticeVersion": "draft-2026-12" }`. `status` is `NOT_SET`, `GRANTED` or `DECLINED`.

- Allowing needs the current notice version (otherwise 409 `NOTICE_CHANGED`). Withdrawing works with any version.
- Saving the profile never sets this choice. Ask separately, with nothing preselected.

### `DELETE /skin-profile/data`

Deletes the profile, all answers, allergies, owned products, analyses and anything derived from them. Orders and reviews stay. The privacy choice also stays, so that a refusal keeps being respected. Always `200`, also when there is nothing to delete.

`DELETE /skin-profile` is the older endpoint: it keeps past analyses, but removes the allergies, other questionnaire-only answers and owned products. New clients should offer `DELETE /skin-profile/data`.

## 5. Owned products

`GET`, `PUT` and `DELETE` all return the full list:

```json
{ "limit": 50,
  "items": [{ "usage": "IN_USE", "createdAt": "…", "updatedAt": "…",
    "product": { "id": "uuid", "slug": "…", "name": "Gentle Cleanser", "nameAr": null, "nameEn": null, "brand": null, "imageUrl": null, "isAvailable": true } }] }
```

- `PUT /owned-products/:productId` body `{ "usage": "…" }`, values `IN_USE` (default) or `NOT_IN_USE`. It adds the product or changes its usage.
- `404` when the product is not sold. `400` with reason `OWNED_PRODUCTS_LIMIT` above 50 products.
- `DELETE` is safe to repeat.
- `GET /owned-products/suggestions` returns `{ "items": [product] }`: up to 12 products from received orders. Nothing is added until the customer chooses it.

## 6. Skin analysis

`POST /skin-analysis` still accepts `{ "imageUrl": "…" }`, which is now optional. The image is never opened or used. It returns `201`, or `400` without a profile.

```json
{
  "id": "01a2c1af-431a-7230-b769-ef06fc5fe857", "imageUrl": null, "status": "COMPLETED",
  "createdAt": "…", "startedAt": "…", "completedAt": "…",
  "result": {
    "skinType": null,
    "concerns": [{ "id": "uuid", "code": "DRYNESS", "name": "Dryness & Dehydration" }],
    "confidenceScore": null,
    "metrics": [],
    "headlineGoal": null,
    "summary": "Based on your answers: skin type not known with concerns about dryness & dehydration.",
    "recommendations": [],
    "assessment": {
      "method": "QUESTIONNAIRE", "provenance": "QUESTIONNAIRE", "questionnaireVersion": 1,
      "completion": { "status": "COMPLETE", "missing": [] }, "carePath": "STANDARD",
      "skinType": { "status": "UNKNOWN", "value": null },
      "sensitivity": { "status": "SELECTED", "value": "MODERATE" },
      "concerns": { "status": "SELECTED", "values": [{ "id": "uuid", "code": "DRYNESS", "nameEn": "Dryness & Dehydration", "nameAr": "الجفاف ونقص الترطيب" }] },
      "goals": { "status": "NOT_ANSWERED", "values": [] },
      "allergies": { "status": "SELECTED", "ingredients": [], "hasUnlisted": true },
      "preferences": { "currentRoutine": null, "routineComplexity": null, "textures": ["GEL"], "fragrance": null, "productPreference": null },
      "notices": [{ "code": "NOT_MEDICAL", "textEn": "…", "textAr": "…" }]
    }
  }
}
```

**Deprecated:** `confidenceScore` is always null and `metrics` is always empty, also for analyses made before Phase 02. They remain only so that the shape does not change. Use `assessment`.

## 7. Recommendations

`GET /recommendations` keeps its request and response. What changed:

- Customers who filled in the new questionnaire get suggestions only after allowing them. Otherwise: `200`, empty `items`, `basedOn.skinProfile: false`.
- Customers of the older form keep their suggestions until they decline.
- Products that contain a declared allergen, or list it as an allergen, are left out. This works only for products with ingredient data.
- `basedOn.skinAnalysis` stays `false`.

## 8. Older clients

Older request bodies still work. An older update cannot erase newer answers. **This is not full backward compatibility:** values that were never null can now be null.

| Field | Before | Now | An old app that assumes a value may |
|---|---|---|---|
| `GET /skin-profile` → `skinType` | Object | Null when "not sure" | Crash |
| → `questionnaire.ageRange` | Enum | Null when under 18 | Crash or show a blank |
| → `questionnaire.productPreference` | Enum | Null when not answered or "no preference" | Crash or show a blank |
| Analysis → `result.skinType` | Object | Null when "not sure" | Crash |
| Analysis → `result.confidenceScore` | Number | Null | Crash, or show "null%" |
| Analysis → `result.metrics` | 5 scores | Empty | Show an empty chart |

The new values are never sent through the older fields: `UNDER_18` and `NO_PREFERENCE` are reported as null.

Old client, unchanged:

```http
PATCH /api/v1/skin-profile
{ "concernIds": ["uuid"] }
```

New client, same change:

```http
PUT /api/v1/skin-profile/answers
{ "questionnaireVersion": 1, "expectedProfileVersion": 3, "noticeVersion": "draft-2026-12", "answers": { "concerns": ["uuid"] } }
```

### Changes the mobile app needs

The mobile source is not in this repository, so nothing was tested on a device.

1. **Before release:** accept null in every field of the table above.
2. **Before release:** stop showing `confidenceScore` and `metrics`, and remove "AI" and face-scan wording and any selfie step.
3. Render the questionnaire from the API, in English and Arabic, and save with `PUT /answers`.
4. Handle both 409 reasons.
5. Add the privacy choice, "delete my skin data" and owned products.
6. Always show `notices`.

## 9. Dashboard: questionnaire

Reading needs `PRODUCTS_VIEW` or `SKIN_QUESTIONNAIRE_MANAGE`. Changing needs `SKIN_QUESTIONNAIRE_MANAGE`.

| Method and path under `/admin/skin-questionnaire` | Body | Result |
|---|---|---|
| `GET /` | — | State: `current`, `draft` (or null), `questions` |
| `GET /preview` | — | The draft as customers would see it, plus `isDraft` |
| `GET /versions`, `GET /versions/:version` | — | Published versions |
| `PUT /draft` | `{ expectedRevision, config }` (0 creates the draft) | New state |
| `DELETE /draft` | `{ expectedRevision }` | New state |
| `POST /publish` | `{ expectedRevision }` | New state |

- `409 STALE_VERSION`: another manager saved first.
- `422`: the draft breaks a rule. A draft is always publishable, and safety questions cannot be hidden.
- `403`: missing permission.

## 10. Dashboard: a customer's answers

`GET /admin/users/:id/skin-profile` needs `SKIN_PROFILES_VIEW`. It returns `{ age, profile, submittedAt, updatedAt }`, where `profile` has the shape of `assessment` in §6. `404` when there is no profile.

Every opening is written to the audit log **before** the data is returned, without any answer in the record. If the log cannot be written, the request fails.

`GET /admin/users/:id` no longer contains skin answers: `skinProfile` is always null, and `hasSkinProfile` says whether one exists.

## 11. Dashboard: shared lists

`PATCH` on ingredients, ingredient groups, routine steps and taxonomies now **requires** `expectedVersion`, from the `version` field of each record. A missing value gives `422`, an outdated one `409 STALE_VERSION`. The dashboard in this repository sends it; any other client must be updated.
