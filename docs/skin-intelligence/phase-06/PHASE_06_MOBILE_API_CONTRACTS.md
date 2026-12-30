# Mobile API contracts: Skin Intelligence

For the developer of the ORE Care mobile app. State of 30 December 2026. Start with the [integration guide](PHASE_06_MOBILE_INTEGRATION_GUIDE.md).

The examples are real answers, recorded from a local test server with invented products and customers. Long lists are shortened to one entry (`…` marks it). Ids, times and prices are examples.

**Contents:** [1 Basics](#1-basics) · [2 Features](#2-features) · [3 Questionnaire](#3-questionnaire) · [4 Answers and profile](#4-answers-and-profile) · [5 Privacy](#5-privacy) · [6 Owned products](#6-owned-products) · [7 Older endpoints](#7-older-endpoints) · [8 Routine](#8-routine) · [9 Suggestions](#9-suggestions) · [10 Activity](#10-activity) · [11 Notifications](#11-notifications) · [12 Errors](#12-errors) · [13 Codes](#13-codes)

## 1. Basics

- **Base address:** `https://<server>/api/v1`. All bodies are JSON.
- **Sign-in:** `Authorization: Bearer <accessToken>`. An access token lasts 15 minutes.
- **Renewal:** `POST /auth/refresh` with `{ "refreshToken": "…" }` answers `data.accessToken` and `data.refreshToken`. Each refresh token works **once**. Using one twice ends every session of the customer, so only one renewal may run at a time.
- **Times** are UTC (`2026-12-30T13:47:29.381Z`). Times of day are `HH:mm`. Days of the week are 0 (Sunday) to 6.
- **Texts** come in both languages with the endings `En` and `Ar`. Arabic can be `null` for products and options; use English then.
- **Unknown fields** in a request body of the new endpoints are refused with 422.

Every success:

```json
{ "success": true, "message": "…", "data": { } }
```

Every error (see [12](#12-errors)):

```json
{
  "success": false,
  "message": "Your skin profile was changed somewhere else. Reload it and try again.",
  "code": "CONFLICT",
  "error": {
    "code": "CONFLICT",
    "message": "Your skin profile was changed somewhere else. Reload it and try again.",
    "details": {
      "reason": "STALE_VERSION"
    }
  }
}
```

**Overview.** "Guest": works without signing in. "Off": what happens while the feature is off.

| Request | Guest | Off |
|---|---|---|
| `GET /features` | Yes | Works |
| `GET /skin-profile/questionnaire`, `/questionnaire/versions/{version}`, `/ingredients` | Yes | Works |
| `GET /skin-profile/details`, `PUT /skin-profile/answers`, `DELETE /skin-profile/data` | No | Works |
| `GET`, `PUT /skin-profile/privacy` | No | Works |
| `GET`, `PUT`, `DELETE /skin-profile/owned-products…` | No | Works |
| `/routines…` | No | 403 `FEATURE_NOT_AVAILABLE`, except `DELETE /routines/{id}` |
| `GET /recommendations/home`, `/products/{id}`, `/sections/{section}` | Yes | General lists only |
| `POST /recommendations/events` | Yes | 403 |
| `PUT /recommendations/feedback/{productId}` | No | 403 |
| `DELETE /recommendations/feedback/{productId}`, `DELETE /recommendations/history` | No | Works |
| `GET /recommendations` (older) | No | Works; not controlled by the switch |

A guest sends **no** `Authorization` header. An expired or wrong one is answered with 401, also where guests are welcome.

## 2. Features

`GET /features`

```json
{
  "skinRoutine": true,
  "personalizedRecommendations": true
}
```

## 3. Questionnaire

`GET /skin-profile/questionnaire` returns the version customers should answer now. `GET /skin-profile/questionnaire/versions/{version}` returns an earlier one, or 404.

```json
{
  "version": 1,
  "publishedAt": "2026-12-30T13:29:42.345Z",
  "notice": {
    "version": "draft-2026-12-b",
    "textEn": "This assessment uses only the answers you give. It does not analyse photos and it is not a medical diagnosis. If you allow it, we use your answers and what you do in the store while signed in (products you look at, save, add to your cart, buy and rate) to suggest products. You can change this or delete this data at any time.",
    "textAr": "يعتمد هذا التقييم على إجاباتك فقط. لا يحلل الصور وليس تشخيصًا طبيًا. إذا سمحت بذلك، نستخدم إجاباتك وما تفعله في المتجر أثناء تسجيل دخولك (المنتجات التي تشاهدها أو تحفظها أو تضيفها إلى السلة أو تشتريها أو تقيّمها) لاقتراح منتجات. يمكنك تغيير ذلك أو حذف هذه البيانات في أي وقت."
  },
  "screens": [
    {
      "key": "skinType",
      "titleAr": "بشرتك",
      "titleEn": "Your skin",
      "descriptionAr": "اختر الأقرب إليك. لا بأس إن لم تكن متأكدًا.",
      "descriptionEn": "Choose what describes you best. It is fine not to be sure.",
      "questions": [
        {
          "key": "skinType",
          "type": "SINGLE_SELECT",
          "required": true,
          "titleEn": "How would you describe your skin type?",
          "titleAr": "كيف تصف نوع بشرتك؟",
          "descriptionEn": null,
          "descriptionAr": null,
          "visibleWhen": null,
          "options": [
            {
              "value": "01a2c734-a1d9-7404-88a5-8be94c8ab637",
              "code": "OILY",
              "labelEn": "Oily Skin",
              "labelAr": "بشرة دهنية",
              "descriptionEn": "Characterized by excess sebum production, visible pores, and frequent shine throughout the day.",
              "descriptionAr": null,
              "exclusive": false,
              "adultsOnly": false
            },
            {
              "value": "NOT_SURE",
              "code": "NOT_SURE",
              "labelEn": "Not sure",
              "labelAr": "لست متأكدًا",
              "descriptionEn": null,
              "descriptionAr": null,
              "exclusive": false,
              "adultsOnly": false
            },
            "…"
          ],
          "maxSelections": null,
          "min": null,
          "max": null,
          "currency": null
        }
      ]
    },
    "…"
  ]
}
```

| Field | Meaning |
|---|---|
| `version` | Send back as `questionnaireVersion` |
| `notice` | Show it before the first question. Send `notice.version` back as `noticeVersion` |
| `screens[].questions[]` | In the order to show. A question that was switched off is not sent |
| `type` | `SINGLE_SELECT`, `MULTI_SELECT`, `ALLERGIES`, `OWNED_PRODUCTS`, `NUMBER`, `TIME`, `TIMEZONE` |
| `required` | Must be answered before a routine can be made. Answers can still be saved without it |
| `visibleWhen` | Show the question only when the answer to `question` is one of `in`. Null: always |
| `options[].value` | **What you send back.** An id for skin types, concerns and goals, otherwise a code. Ids differ between servers |
| `options[].exclusive` | Cannot be combined with others, such as "No specific concerns" |
| `options[].adultsOnly` | Hide it when the customer chose "Under 18" |
| `maxSelections`, `min`, `max`, `currency` | Limits. Null when they do not apply |

**Questions of version 1.** Build the screen from the answer above, not from this table. The owner can change wording, order and active options without a new app.

| Key | Type | Required | Values |
|---|---|---|---|
| `ageRange` | `SINGLE_SELECT` | Yes | `UNDER_18`, `AGE_18_25`, `AGE_25_35`, `AGE_35_PLUS` |
| `skinType` | `SINGLE_SELECT` | Yes | id, or `NOT_SURE` |
| `sensitivity` | `SINGLE_SELECT` | Yes | `LOW`, `MODERATE`, `HIGH`, `NOT_SURE` |
| `concerns` | `MULTI_SELECT` | Yes | ids (10 at most), or only `NONE` |
| `goals` | `MULTI_SELECT` | No | ids, 10 at most |
| `allergies` | `ALLERGIES` | Yes | `NONE`, `KNOWN`, `OTHER`, `NOT_SURE`, with ingredients |
| `currentRoutine` | `SINGLE_SELECT` | No | `NONE`, `BASIC`, `REGULAR` |
| `ownedProducts` | `OWNED_PRODUCTS` | No | Saved through [section 6](#6-owned-products), not with the answers. Only when `currentRoutine` is `BASIC` or `REGULAR` |
| `routineComplexity` | `SINGLE_SELECT` | No | `BASIC`, `COMPLETE`, `NO_PREFERENCE` |
| `textures` | `MULTI_SELECT` | No | `GEL`, `LOTION`, `CREAM`, or only `NO_PREFERENCE` |
| `fragrance` | `SINGLE_SELECT` | No | `FRAGRANCE_FREE`, `LIGHT_FRAGRANCE`, `NO_PREFERENCE` |
| `productPreference` | `SINGLE_SELECT` | No | `NATURAL`, `PREMIUM`, `SIMPLE_ROUTINE`, `NO_PREFERENCE` |
| `budget` | `NUMBER` | No | 1 to 100,000 with two decimals at most |
| `morningTime`, `eveningTime` | `TIME` | No | `HH:mm` |
| `timezone` | `TIMEZONE` | No | Such as `Asia/Riyadh`. Fill in the one of the device |

**Ingredients for allergies:** `GET /skin-profile/ingredients?search=glyc`, two letters or more.

```json
{
  "items": [
    {
      "id": "01a2c734-a53d-70bb-9d15-c5bc6643261c",
      "nameEn": "Synthetic Base",
      "nameAr": "مكوّن تجريبي أساسي"
    },
    "…"
  ]
}
```

An empty list is normal. Offer "It is not in the list" (`OTHER`) then.

## 4. Answers and profile

`GET /skin-profile/details`

```json
{
  "exists": true,
  "version": 1,
  "questionnaireVersion": 1,
  "provenance": "QUESTIONNAIRE",
  "completion": {
    "status": "COMPLETE",
    "missing": []
  },
  "age": {
    "range": "AGE_25_35",
    "source": "ANSWER"
  },
  "carePath": "STANDARD",
  "answers": {
    "ageRange": "AGE_25_35",
    "skinType": "01a2c734-a1d9-7404-88a5-8be94c8ab637",
    "sensitivity": "LOW",
    "concerns": [
      "01a2c734-a1e2-7654-b79a-3ac1049d1312"
    ],
    "goals": [
      "01a2c734-a1e5-7131-a67f-0c5811895957"
    ],
    "allergies": {
      "selection": [
        "NONE"
      ],
      "ingredients": []
    },
    "currentRoutine": null,
    "routineComplexity": null,
    "textures": [
      "GEL"
    ],
    "fragrance": null,
    "productPreference": null,
    "budget": {
      "amount": 300,
      "currency": "SAR"
    },
    "morningTime": "07:30",
    "eveningTime": null,
    "timezone": "Asia/Riyadh"
  },
  "statuses": {
    "ageRange": "SELECTED",
    "skinType": "SELECTED",
    "sensitivity": "SELECTED",
    "concerns": "SELECTED",
    "goals": "SELECTED",
    "allergies": "NONE",
    "currentRoutine": "NOT_ANSWERED",
    "routineComplexity": "NOT_ANSWERED",
    "textures": "SELECTED",
    "fragrance": "NOT_ANSWERED",
    "productPreference": "NOT_ANSWERED",
    "budget": "SELECTED",
    "morningTime": "SELECTED",
    "eveningTime": "NOT_ANSWERED",
    "timezone": "SELECTED"
  },
  "notices": [
    {
      "code": "NOT_MEDICAL",
      "textEn": "This is based only on your answers. It is not a medical diagnosis.",
      "textAr": "يعتمد هذا على إجاباتك فقط، وليس تشخيصًا طبيًا."
    }
  ],
  "submittedAt": "2026-12-30T13:47:27.999Z",
  "createdAt": "2026-12-30T13:47:28.006Z",
  "updatedAt": "2026-12-30T13:47:28.006Z",
  "currentQuestionnaireVersion": 1
}
```

| Field | Meaning |
|---|---|
| `exists` | False: no profile yet. `version` is 0, `answers` and `statuses` are null |
| `version` | Send back as `expectedProfileVersion` |
| `questionnaireVersion` | Version last answered. Lower than `currentQuestionnaireVersion`: offer to check the answers again |
| `provenance` | `QUESTIONNAIRE`, `EARLIER_FORM` (a customer of the old app: some answers are missing), or null |
| `completion.status` | `NOT_STARTED`, `INCOMPLETE`, `COMPLETE`. `missing` lists the keys of required questions |
| `age.source` | `DATE_OF_BIRTH` (from the account, wins over the answer) or `ANSWER` |
| `carePath` | `STANDARD`, or `GENERAL_CARE`: under 18 or age unknown |
| `statuses` | By key: `NOT_ANSWERED`, `UNKNOWN` ("not sure"), `NONE`, `NO_PREFERENCE`, `SELECTED`. Tells "not sure" from "not answered", which are both `null` in `answers` |

`PUT /skin-profile/answers`

```json
{
  "questionnaireVersion": 1,
  "expectedProfileVersion": 0,
  "noticeVersion": "draft-2026-12-b",
  "answers": {
    "ageRange": "AGE_25_35",
    "skinType": "01a2c734-a1d9-7404-88a5-8be94c8ab637",
    "sensitivity": "LOW",
    "concerns": ["NONE"],
    "allergies": { "selection": ["KNOWN"], "ingredientIds": ["01a2c734-a4c1-7a10-9f3e-0c1d2e3f4a5b"] },
    "budget": 300,
    "eveningTime": null
  }
}
```

- Send only what changed. **A key that is left out keeps its answer; `null` clears it.** Required questions cannot be cleared.
- Saving part of the answers is allowed. The answer is the same object as `GET /skin-profile/details`.
- `KNOWN` needs `ingredientIds` (30 at most). `KNOWN` and `OTHER` can be combined; `NONE` and `NOT_SURE` cannot be combined with anything.
- When the age becomes "Under 18", options for adults are removed from the stored answers. An optional answer whose question no longer applies (`visibleWhen`) is cleared.
- Saving makes the current routine `OUTDATED`.

| Status | Reason | When | What to do |
|---|---|---|---|
| 400 | | An option no longer exists (`details.invalidIds`) | Load the questionnaire again |
| 404 | | Unknown questionnaire version | Load the questionnaire again |
| 409 | `STALE_VERSION` | The profile was changed elsewhere | Load the details, keep the customer's changes, ask to save again |
| 409 | `NOTICE_CHANGED` | The notice is newer than the one read | Show the new notice, keep the answers |
| 422 | | Invalid answers | `errors[].path` is `answers.<key>…` |

**Deleting**

| Request | Deletes |
|---|---|
| `DELETE /skin-profile/data` | Answers, assessments, products the customer has, routines, reminders and their messages, activity. **The choice about personal suggestions stays**; to withdraw it, also send `PUT /skin-profile/privacy` with `false` |
| `DELETE /skin-profile` (older) | The profile and its routines. Earlier assessments stay |
| `DELETE /recommendations/history` | Recorded activity and "Not interested" |

Each answers 200 with a message. `DELETE /skin-profile/data` also works when nothing is stored.

## 5. Privacy

`GET /skin-profile/privacy`

```json
{
  "personalization": {
    "status": "GRANTED",
    "noticeVersion": "draft-2026-12-b",
    "decidedAt": "2026-12-30T13:47:28.705Z"
  },
  "activity": "ALLOWED",
  "currentNoticeVersion": "draft-2026-12-b"
}
```

`PUT /skin-profile/privacy` with `{ "granted": true, "noticeVersion": "draft-2026-12-b" }` answers the same object, or 409 `NOTICE_CHANGED`.

- `personalization.status`: `NOT_SET`, `GRANTED`, `DECLINED`.
- Refusing takes effect at once: personal lists disappear, the activity is deleted and reminders stop. The answers stay until the customer deletes them.
- Agreeing needs its own clear action. Do not combine it with saving the answers or with other terms.

| `activity` | Meaning | App |
|---|---|---|
| `ALLOWED` | What the customer does is recorded and used | Report views, show "Not interested" |
| `AGE_RESTRICTED` | Under 18, or the age is unknown | Report no views, hide "Not interested". `personalization.status` can still be `GRANTED` |
| `NOT_ALLOWED` | Not asked yet, or refused | Same; offer the choice |
| `NOTICE_OUTDATED` | Agreed to an earlier notice that did not mention activity | Same; show the new notice and ask again |

## 6. Owned products

Products the customer already has. The routine can use them, so they need not be bought again.

`GET /skin-profile/owned-products`

```json
{
  "items": [
    {
      "usage": "IN_USE",
      "createdAt": "2026-12-30T13:47:28.755Z",
      "updatedAt": "2026-12-30T13:47:28.755Z",
      "product": {
        "id": "01a2c734-a5d3-7072-99ee-769e1f8a169f",
        "slug": "synthetic-0",
        "name": "Synthetic Cleanser",
        "nameAr": "غسول تجريبي",
        "nameEn": "Synthetic Cleanser",
        "brand": null,
        "imageUrl": null,
        "isAvailable": true
      }
    }
  ],
  "limit": 50
}
```

| Request | |
|---|---|
| `GET /skin-profile/owned-products/suggestions` | Products from received orders that are not in the list. Only a proposal; nothing is added by itself. Entries as `product` above |
| `PUT /skin-profile/owned-products/{productId}` with `{ "usage": "IN_USE" }` or `"NOT_IN_USE"` | Adds or changes. Returns the list |
| `DELETE /skin-profile/owned-products/{productId}` | Removes. Returns the list; no error when it was not there |

The limit is 50: the next one is answered with 400 `OWNED_PRODUCTS_LIMIT`. Only products of the store can be added.

## 7. Older endpoints

They stay for the app that is installed today. New screens use sections 4 and 9.

**`GET /skin-profile`** with everything that can now be null:

```json
{
  "exists": true,
  "skinType": null,
  "concerns": [],
  "goals": [
    {
      "id": "01a2c734-a1e5-7131-a67f-0c5811895957",
      "code": "HYDRATION",
      "name": "Deep Hydration & Plumpness"
    }
  ],
  "questionnaire": {
    "ageRange": null,
    "productPreference": null,
    "submittedAt": "2026-12-30T13:47:28.222Z"
  },
  "createdAt": "2026-12-30T13:47:28.226Z",
  "updatedAt": "2026-12-30T13:47:28.226Z"
}
```

**`GET /skin-analysis/{id}`** (also the answer of `POST /skin-analysis`). The items of the list `GET /skin-analysis` have only `id`, `imageUrl`, `status` and `createdAt`:

```json
{
  "id": "01a2c734-ae92-707a-ba3a-9f58d4965d2a",
  "imageUrl": null,
  "status": "COMPLETED",
  "createdAt": "2026-12-30T13:47:28.289Z",
  "startedAt": "2026-12-30T13:47:28.289Z",
  "completedAt": "2026-12-30T13:47:28.289Z",
  "result": {
    "skinType": null,
    "concerns": [],
    "confidenceScore": null,
    "metrics": [],
    "headlineGoal": "Deep Hydration & Plumpness",
    "summary": "Based on your answers: skin type not known.",
    "recommendations": [],
    "assessment": {
      "method": "QUESTIONNAIRE",
      "provenance": "QUESTIONNAIRE",
      "questionnaireVersion": 1,
      "completion": {
        "status": "COMPLETE",
        "missing": []
      },
      "carePath": "GENERAL_CARE",
      "skinType": {
        "status": "UNKNOWN",
        "value": null
      },
      "sensitivity": {
        "status": "SELECTED",
        "value": "LOW"
      },
      "concerns": {
        "status": "NONE",
        "values": []
      },
      "goals": {
        "status": "SELECTED",
        "values": [
          {
            "id": "01a2c734-a1e5-7131-a67f-0c5811895957",
            "code": "HYDRATION",
            "nameEn": "Deep Hydration & Plumpness",
            "nameAr": "ترطيب عميق وامتلاء"
          }
        ]
      },
      "allergies": {
        "status": "NONE",
        "ingredients": [],
        "hasUnlisted": false
      },
      "preferences": {
        "currentRoutine": null,
        "routineComplexity": null,
        "textures": null,
        "fragrance": null,
        "productPreference": "NO_PREFERENCE"
      },
      "notices": [
        {
          "code": "NOT_MEDICAL",
          "textEn": "This is based only on your answers. It is not a medical diagnosis.",
          "textAr": "يعتمد هذا على إجاباتك فقط، وليس تشخيصًا طبيًا."
        },
        "…"
      ]
    }
  }
}
```

- `confidenceScore` is always null, `metrics` and `recommendations` are always empty.
- `assessment` is new and holds the answers with their status. The result only repeats what the customer said.
- `imageUrl` is accepted and returned, but never looked at. Do not offer photos.
- `POST /skin-analysis` needs a profile, otherwise 400.

**`GET /recommendations?page=1&limit=20`**

```json
{
  "items": [
    {
      "product": {
        "id": "01a2c734-a985-707a-8354-e4529e262157",
        "name": "Synthetic Night Drops",
        "nameAr": "قطرات ليلية تجريبية",
        "nameEn": "Synthetic Night Drops",
        "sizeValue": null,
        "sizeUnit": null,
        "slug": "synthetic-4",
        "shortDescription": null,
        "keyIngredient": null,
        "sku": "QA-ROUTINE-4",
        "brand": null,
        "categories": [],
        "primaryImage": null,
        "price": 100,
        "regularPrice": 100,
        "salePrice": null,
        "compareAtPrice": null,
        "onSale": false,
        "currency": "SAR",
        "inStock": true,
        "availableQuantity": 500,
        "ratingAvg": 0,
        "ratingCount": 0
      },
      "score": 100,
      "reasons": [
        "Matches oily skin skin",
        "…"
      ]
    },
    "…"
  ],
  "basedOn": {
    "skinProfile": true,
    "skinAnalysis": false
  },
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 5,
    "totalPages": 1
  }
}
```

`score` is an internal order from 1 to 100. Do not show it. The list is empty without a profile, without permission after the new questionnaire, for customers under 18 or of unknown age, with unknown allergies, and until products are approved.

## 8. Routine

### 8.1 Current routine

`GET /routines/current`

```json
{
  "routine": {
    "id": "01a2c734-b2e2-7435-8897-40c4c7d109e5",
    "version": 1,
    "isActive": true,
    "status": "COMPLETE",
    "state": {
      "status": "CURRENT",
      "reasons": []
    },
    "createdAt": "2026-12-30T13:47:29.381Z",
    "archivedAt": null,
    "replacedRoutineId": null,
    "basedOn": {
      "profileVersion": 1,
      "templateVersion": 1,
      "engine": "rules-v1"
    },
    "complexity": "BASIC",
    "carePath": "STANDARD",
    "notices": [
      {
        "code": "NOT_MEDICAL_ADVICE",
        "textEn": "This is general cosmetic guidance based on your answers, not medical advice. Stop using a product that irritates your skin.",
        "textAr": "هذه إرشادات تجميلية عامة بناءً على إجاباتك وليست نصيحة طبية. توقف عن استخدام أي منتج يهيج بشرتك."
      },
      {
        "code": "NO_BUDGET_SET",
        "textEn": "You did not set a budget, so none was applied.",
        "textAr": "لم تحدد ميزانية، لذلك لم يتم تطبيق أي حد."
      }
    ],
    "cost": {
      "currency": "SAR",
      "estimated": 180,
      "current": 180,
      "budget": null,
      "limitedByBudget": false
    },
    "schedule": {
      "morningTime": null,
      "eveningTime": null,
      "timezone": null,
      "remindersEnabled": false
    },
    "periods": [
      {
        "period": "MORNING",
        "titleEn": "Morning routine",
        "titleAr": "الروتين الصباحي",
        "descriptionEn": "Simple steps for the start of the day.",
        "descriptionAr": "خطوات بسيطة لبداية اليوم.",
        "steps": [
          {
            "id": "01a2c734-b2e2-7435-8897-47b7a91274cf",
            "order": 1,
            "code": "CLEANSER",
            "nameEn": "Cleanser",
            "nameAr": "غسول",
            "isRequired": true,
            "status": "SELECTED",
            "unavailable": null,
            "product": {
              "id": "01a2c734-a5d3-7072-99ee-769e1f8a169f",
              "slug": "synthetic-0",
              "name": "Synthetic Cleanser",
              "nameAr": "غسول تجريبي",
              "nameEn": "Synthetic Cleanser",
              "brand": null,
              "imageUrl": null,
              "sizeValue": null,
              "sizeUnit": null,
              "price": 40,
              "compareAtPrice": null,
              "currency": "SAR",
              "availability": "IN_STOCK"
            },
            "isOwned": false,
            "reasons": [
              {
                "code": "MATCHES_SKIN_TYPE",
                "textEn": "Meant for your skin type",
                "textAr": "مخصص لنوع بشرتك"
              },
              {
                "code": "SUPPORTS_GOAL",
                "textEn": "Fits a goal you chose",
                "textAr": "يناسب هدفًا اخترته"
              }
            ],
            "review": [],
            "usage": {
              "status": "CURRENT",
              "frequency": "DAILY",
              "maxUsesPerWeek": null,
              "instructionsEn": "Synthetic instructions for the cleanser step.",
              "instructionsAr": "تعليمات تجريبية لهذه الخطوة.",
              "notesEn": null,
              "notesAr": null,
              "warningsEn": null,
              "warningsAr": null,
              "cautions": []
            },
            "scheduledDays": null,
            "canChooseDays": false
          },
          "…"
        ]
      },
      {
        "period": "NIGHT",
        "titleEn": "Evening routine",
        "titleAr": "الروتين المسائي",
        "descriptionEn": "Simple steps for the end of the day.",
        "descriptionAr": "خطوات بسيطة لنهاية اليوم.",
        "steps": [
          "… same shape"
        ]
      }
    ]
  },
  "readiness": {
    "canGenerate": true,
    "reasons": []
  }
}
```

Without a routine, `routine` is null. `readiness` says whether one can be made, and why not:

```json
{
  "routine": null,
  "readiness": {
    "canGenerate": false,
    "reasons": [
      {
        "code": "NO_PROFILE",
        "textEn": "Answer the skin questionnaire first.",
        "textAr": "أجب عن استبيان البشرة أولًا."
      }
    ]
  }
}
```

| Field | Meaning |
|---|---|
| `version` | Send back as `expectedVersion` |
| `status` | `COMPLETE`, or `PARTIAL` when a required step has no product |
| `cost.current` | What the customer would have to buy today. Null for an earlier routine. `estimated` is the price when it was made |
| `cost.limitedByBudget` | A product was left out because of the budget |
| `periods` | Always two: `MORNING`, then `NIGHT`. `steps` can be empty |
| `steps[].order` | Can skip numbers. Count the steps yourself |
| `steps[].product` | Null for an empty step; `unavailable` says why |
| `steps[].product.availability` | `IN_STOCK`, `OUT_OF_STOCK`, `NOT_SOLD` |
| `steps[].isOwned` | The customer has it already |
| `steps[].reasons` | Why it was chosen |
| `steps[].review` | What is wrong with it now. Usually empty |
| `steps[].usage.status` | `CURRENT`; `HISTORICAL` in an earlier routine; `WITHDRAWN`: the instructions are null |
| `steps[].usage.frequency` | `DAILY`, `EVERY_OTHER_DAY`, `WEEKLY_LIMIT` (with `maxUsesPerWeek`), `AS_NEEDED` |
| `steps[].usage.warnings…`, `cautions` | **Always show them** |
| `steps[].scheduledDays` | Null: not chosen. Offer days only when `canChooseDays` is true |

| `state.status` | Show | Swap | Add to cart |
|---|---|---|---|
| `CURRENT` | Yes | Yes | Yes |
| `OUTDATED` | Yes, with `state.reasons` and an offer to make a new one | No (409 `ROUTINE_OUTDATED`) | Yes. Every product is checked again |
| `NEEDS_REVIEW` | With a clear message not to follow it for now | No | No (409 `ROUTINE_NEEDS_REVIEW`) |
| `ARCHIVED` | As an earlier routine | No | No (409 `ROUTINE_NOT_ACTIVE`) |

### 8.2 Making one

`POST /routines` with `{ "useOwnedProducts": true }` and the header `Idempotency-Key: <UUID>`

Make one key per tap. Send the same key when you repeat the request after a lost connection: the server then returns the first result with 200 and the header `Idempotency-Replayed: true`. The answer is `outcome`, `reasons` and `routine` (as above, or null).

| `outcome` | Status | Meaning |
|---|---|---|
| `COMPLETE` | 201 | Every required step has a product |
| `PARTIAL` | 201 | Saved, but a required step is empty |
| `BLOCKED` | 200 | Nothing was made; something is missing or not allowed |
| `NO_ELIGIBLE_PRODUCTS` | 200 | No approved product fits |

```json
{
  "outcome": "BLOCKED",
  "reasons": [
    {
      "code": "ALLERGY_INFORMATION_INSUFFICIENT",
      "textEn": "We cannot check products against an allergy that is unknown or not in our list, so we do not choose any for you. Please ask a pharmacist or doctor.",
      "textAr": "لا يمكننا فحص المنتجات في حالة حساسية غير معروفة أو غير موجودة في قائمتنا، لذلك لا نختار لك أي منتج. يُرجى سؤال صيدلي أو طبيب."
    }
  ],
  "routine": null
}
```

**`BLOCKED` is a normal answer, not an error.** A new routine replaces the active one, which moves to the history. Errors: 409 `GENERATION_CONFLICT` (try again), 409 `IDEMPOTENCY_KEY_CONFLICT` (use a new key), 429 `ROUTINE_LIMIT` with `limit`: new routines and swaps within 24 hours, 30 by default.

### 8.3 Alternatives and swapping

`GET /routines/{id}/steps/{stepId}/alternatives` returns 10 at most, best first. Works for empty steps too.

```json
{
  "items": [
    {
      "product": {
        "id": "01a2c734-a6c4-734a-afd3-4e36fbdfe3b4",
        "slug": "synthetic-1",
        "name": "Synthetic Milk Cleanser",
        "nameAr": "غسول حليبي تجريبي",
        "nameEn": "Synthetic Milk Cleanser",
        "brand": null,
        "imageUrl": null,
        "sizeValue": null,
        "sizeUnit": null,
        "price": 30,
        "compareAtPrice": null,
        "currency": "SAR",
        "availability": "IN_STOCK"
      },
      "isOwned": false,
      "isSimilar": false,
      "reasons": [
        {
          "code": "MATCHES_SKIN_TYPE",
          "textEn": "Meant for your skin type",
          "textAr": "مخصص لنوع بشرتك"
        },
        "…"
      ],
      "frequency": "DAILY",
      "appliesTo": [
        {
          "applyTo": "SAME_PRODUCT",
          "routineCost": 270
        },
        "…"
      ]
    }
  ]
}
```

Offer only the scopes in `appliesTo`. `SAME_PRODUCT` changes the morning and evening step together. `routineCost` is what the whole routine would then cost.

`PATCH /routines/{id}/steps/{stepId}` with `{ "expectedVersion": 1, "productId": "…", "applyTo": "STEP" }`

**The answer is a new routine with a new `id`.** The old one is history. Errors: 409 `STALE_VERSION`, `ROUTINE_NOT_ACTIVE`, `ROUTINE_OUTDATED`, `ROUTINE_NEEDS_REVIEW`, `ALTERNATIVE_NOT_AVAILABLE`; 429 `ROUTINE_LIMIT`.

### 8.4 Times, days and reminders

`PUT /routines/{id}/schedule`

```json
{
  "expectedVersion": 1,
  "morningTime": "07:30",
  "eveningTime": null,
  "timezone": "Asia/Riyadh",
  "remindersEnabled": true,
  "steps": [{ "stepId": "…", "days": [1, 4] }]
}
```

All fields except `steps` are required, also when null. A step that is left out keeps its days; `[]` clears them. The answer is the routine with a higher `version`. Problems are 422, for example:

```json
{
  "success": false,
  "message": "Some choices need your attention",
  "code": "VALIDATION_ERROR",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some choices need your attention",
    "details": [
      {
        "path": "timezone",
        "message": "A time zone is needed for reminders"
      }
    ]
  },
  "errors": [
    {
      "path": "timezone",
      "message": "A time zone is needed for reminders"
    }
  ]
}
```

Days that go against the approved use are refused with the path `steps.0.days`.

### 8.5 Cart

`POST /routines/{id}/cart`

| Body | Adds |
|---|---|
| `{}` | Every product of the routine once |
| `{ "scope": "REQUIRED" }` | Only products of required steps |
| `{ "stepIds": ["…"] }` | Only these steps |
| `{ "stepIds": ["…"], "includeOwned": true }` | These, also when the customer has them |

The answer has one entry per product, and the same `cart` as `GET /cart`:

```json
{
  "items": [
    {
      "productId": "01a2c734-a6c4-734a-afd3-4e36fbdfe3b4",
      "outcome": "ADDED"
    },
    "…"
  ],
  "cart": {
    "id": "01a2c734-b5c2-73e9-827a-f82e3adc552c",
    "…": "…"
  }
}
```

| `outcome` | Meaning |
|---|---|
| `ADDED` | Added once |
| `ALREADY_IN_CART` | Not added a second time |
| `ALREADY_OWNED` | The customer has it |
| `OUT_OF_STOCK`, `UNAVAILABLE` | Not added |

The status is 200 even when nothing was added, so read the outcomes.

### 8.6 History

`GET /routines?page=1&limit=20` (50 at most)

```json
{
  "items": [
    {
      "id": "01a2c734-b2e2-7435-8897-40c4c7d109e5",
      "isActive": true,
      "status": "COMPLETE",
      "createdAt": "2026-12-30T13:47:29.381Z",
      "archivedAt": null,
      "complexity": "BASIC",
      "stepCount": 5,
      "estimatedCost": 180,
      "currency": "SAR"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 1,
    "totalPages": 1
  }
}
```

| Request | |
|---|---|
| `GET /routines/{id}` | One routine, as `routine` in 8.1 |
| `POST /routines/{id}/activate` with `{ "expectedVersion": 1 }` | Use an earlier one again. Possible only when the answers are the same and every product still passes the checks |
| `POST /routines/{id}/archive` with `{ "expectedVersion": 1 }` | Stop using the active one |
| `DELETE /routines/{id}` | Delete it, with its reminders. Works while the feature is off |

Unknown, deleted and other customers' routines are all answered with 404.

## 9. Suggestions

| Request | Sections |
|---|---|
| `GET /recommendations/home?limit=10` | `FOR_YOU`, `COMPLETE_ROUTINE`, `RECENTLY_VIEWED`, `BUY_AGAIN`, `POPULAR` |
| `GET /recommendations/products/{productId}?limit=10` | `SIMILAR`, `COMPLEMENTARY`, `BOUGHT_TOGETHER`, `ALSO_LIKE` |
| `GET /recommendations/sections/{section}?limit=10` | One of them, or `ROUTINE_PRODUCTS`. The last four need `productId` as well |

`limit` is 1 to 20 products per section.

```json
{
  "personalization": "ON",
  "activity": "ALLOWED",
  "sections": [
    {
      "section": "FOR_YOU",
      "contextId": "AoBrNQtyAaLHNLjMcpKCCdlr…",
      "titleEn": "Recommended for you",
      "titleAr": "مقترح لك",
      "personalized": true,
      "basis": "PERSONAL",
      "note": {
        "code": "NOT_MEDICAL_ADVICE",
        "textEn": "Chosen from your answers and activity. This is not medical advice.",
        "textAr": "اختيارات بناءً على إجاباتك ونشاطك، وليست نصيحة طبية."
      },
      "items": [
        {
          "product": {
            "id": "01a2c734-a985-707a-8354-e4529e262157",
            "name": "Synthetic Night Drops",
            "nameAr": "قطرات ليلية تجريبية",
            "nameEn": "Synthetic Night Drops",
            "slug": "synthetic-4",
            "sku": "QA-ROUTINE-4",
            "barcode": null,
            "shortDescription": null,
            "price": 100,
            "regularPrice": 100,
            "salePrice": null,
            "compareAtPrice": null,
            "onSale": false,
            "currency": "SAR",
            "sizeValue": null,
            "sizeUnit": null,
            "inStock": true,
            "availableQuantity": 99,
            "ratingAvg": 0,
            "ratingCount": 0,
            "isFeatured": false,
            "brand": null,
            "categories": [],
            "primaryImage": null
          },
          "reasons": [
            {
              "code": "MATCHES_SKIN_TYPE",
              "textEn": "Meant for your skin type",
              "textAr": "مخصص لنوع بشرتك"
            },
            "…"
          ]
        },
        "…"
      ]
    }
  ],
  "omitted": [
    {
      "section": "COMPLETE_ROUTINE",
      "reason": "NOT_ENOUGH_DATA"
    },
    {
      "section": "RECENTLY_VIEWED",
      "reason": "NOT_ENOUGH_DATA"
    },
    {
      "section": "BUY_AGAIN",
      "reason": "NOT_ENOUGH_DATA"
    },
    "…"
  ]
}
```

| Field | Meaning |
|---|---|
| `personalization` | `ON`; `OFF`: the customer did not agree; `SIGN_IN`: guest; `NOT_AVAILABLE`: the feature is off |
| `activity` | See [5](#5-privacy). Null for guests and while the feature is off |
| `sections` | Only sections with products, in the order to show. **Never expect a fixed number** |
| `titleEn`, `titleAr` | Always use them. `FOR_YOU` without a personal basis is called "Popular products", "Featured products" or "New in our store" |
| `personalized` | Made from the customer's own answers, activity or routine |
| `basis` | `PERSONAL`, `OWN_HISTORY`, `OWN_ROUTINE`, `PRODUCT`, `SALES`, `FEATURED`, `NEWEST` |
| `note` | Show it under the title when it is there |
| `contextId` | Send it back unchanged in reports. Valid for 24 hours and only for this customer |
| `items[].product` | The same object as in the product list of the catalogue |
| `items[].isOwned` | Only in routine sections |
| `omitted` | Why a section is missing: `SECTION_DISABLED`, `FEATURE_NOT_AVAILABLE`, `SIGN_IN_REQUIRED`, `PERSONALIZATION_OFF`, `NOT_ENOUGH_DATA`. For support; do not show it |

**"Not interested":** `PUT /recommendations/feedback/{productId}` and, to undo it, `DELETE`. Both answer `{ "productId": "…", "notInterested": true | false }`. The product then stays out of every suggestion for 180 days (the owner can change this). Do not offer it in `RECENTLY_VIEWED`, `BUY_AGAIN` and `ROUTINE_PRODUCTS`. Errors: 409 `AGE_RESTRICTED`, 409 `PERSONALIZATION_NOT_ALLOWED`, 403 `FEATURE_NOT_AVAILABLE`.

## 10. Activity

`POST /recommendations/events`, 1 to 50 events, 60 requests a minute

```json
{
  "events": [
    { "type": "PRODUCT_VIEW", "productId": "…", "source": "SEARCH", "occurredAt": "2026-12-30T13:47:29.000Z" },
    { "type": "IMPRESSION", "contextId": "…" },
    { "type": "CLICK", "contextId": "…", "productId": "…" }
  ]
}
```

- `source` is `SEARCH` when the product was opened from search results, otherwise `OTHER`. The search word is never sent.
- `occurredAt` is optional and at most 24 hours old.
- The answer is 202 with `received` and `stored`. The numbers can differ: repeated events are not stored again, a view from a search is stored as two entries, and what may not be recorded is left out without an error. Do not act on them.
- Opening a product again within the same half hour counts as one view.
- 429 has `retryAfterSeconds`. Drop the events instead of repeating them.

## 11. Notifications

`GET /notifications?type=ROUTINE`, one item:

```json
{
  "id": "98e702b5-58e3-5ccc-b539-bfc33375721a",
  "type": "ROUTINE",
  "title": "Morning routine",
  "message": "It is time for your morning routine. Open ORE Care to see your steps.",
  "data": {
    "event": "ROUTINE_REMINDER",
    "period": "MORNING",
    "routineId": "01a2c734-b503-74fa-b27b-36a187203d60"
  },
  "isRead": false,
  "readAt": null,
  "createdAt": "2026-12-30T13:47:30.279Z"
}
```

`PATCH /notifications/{id}/read` marks it as read. The device is registered as before with `POST /notifications/device-token` and `{ "token": "…", "platform": "android" | "ios" }`. Push content and where a tap leads: [guide, section 5](PHASE_06_MOBILE_INTEGRATION_GUIDE.md#5-reminders-and-notifications).

## 12. Errors

`error.details` is an object with `reason`, a list for 422, or missing. `errors` exists only for 422.

```json
{
  "success": false,
  "message": "Request validation failed",
  "code": "VALIDATION_ERROR",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      {
        "location": "body",
        "path": "answers.allergies.selection",
        "message": "NONE and NOT_SURE cannot be combined with other choices"
      },
      {
        "location": "body",
        "path": "answers.allergies.ingredientIds",
        "message": "Choose the ingredients you are allergic to"
      }
    ]
  },
  "errors": [
    {
      "location": "body",
      "path": "answers.allergies.selection",
      "message": "NONE and NOT_SURE cannot be combined with other choices"
    },
    {
      "location": "body",
      "path": "answers.allergies.ingredientIds",
      "message": "Choose the ingredients you are allergic to"
    }
  ]
}
```

| Status | Reason | Where | What to do |
|---|---|---|---|
| 400 | `OWNED_PRODUCTS_LIMIT` | Owned products | Say that 50 is the limit |
| 401 | | All | Renew the session once, repeat, otherwise sign in |
| 403 | `FEATURE_NOT_AVAILABLE` | Routine, events, feedback | Ask `GET /features`, leave the screen |
| 404 | | Routine, product | Load again |
| 409 | `STALE_VERSION` | Answers, routine | Load again, repeat the change |
| 409 | `NOTICE_CHANGED` | Answers, privacy | Show the new notice |
| 409 | `PERSONALIZATION_NOT_ALLOWED` | Feedback | Open the privacy choices |
| 409 | `AGE_RESTRICTED` | Feedback | Hide the button |
| 409 | `ROUTINE_NOT_ACTIVE`, `ROUTINE_OUTDATED`, `ROUTINE_NEEDS_REVIEW` | Routine | Load again; the state explains it |
| 409 | `ALTERNATIVE_NOT_AVAILABLE` | Swapping | Load the alternatives again |
| 409 | `GENERATION_CONFLICT` | Making a routine | "Please try again" |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` | Making a routine | New key |
| 422 | | All | Show `errors[].message` at the field in `path` |
| 429 | `ROUTINE_LIMIT` | Making and swapping | "Please try again tomorrow" |
| 429 | | Events | Drop them |

`message` is always English. Show your own Arabic text for the reasons above.

## 13. Codes

Show the text that comes with a code. New codes can be added at any time.

| Where | Codes |
|---|---|
| Why no routine is made (`readiness.reasons`, `reasons`) | `NO_PROFILE`, `PERSONALIZATION_NOT_ALLOWED`, `PROFILE_INCOMPLETE`, `ALLERGY_INFORMATION_INSUFFICIENT`, `NO_ELIGIBLE_PRODUCTS` |
| Empty step (`unavailable`) | `NO_APPROVED_PRODUCT`, `NO_SUITABLE_PRODUCT`, `GENERAL_CARE_RESTRICTION`, `OUT_OF_STOCK`, `PRODUCTS_NOT_COMPATIBLE`, `COMPATIBILITY_NOT_CONFIRMED`, `BUDGET_LIMIT` |
| Why a routine product was chosen | `MATCHES_SKIN_TYPE`, `SUITS_ALL_SKIN_TYPES`, `SUITS_SENSITIVE_SKIN`, `SUPPORTS_CONCERN`, `SUPPORTS_GOAL`, `GENERAL_CARE`, `ALREADY_OWNED` |
| Why a routine needs attention (`state.reasons`, `review`) | `PROFILE_CHANGED`, `TEMPLATE_CHANGED`, `NO_LONGER_OFFERED`, `PRODUCT_INFORMATION_CHANGED`, `NO_LONGER_MATCHES_PROFILE`, `COMBINATION_NOT_CONFIRMED` |
| Notices of a routine | `NOT_MEDICAL_ADVICE`, `GENERAL_CARE_ONLY`, `PREFERENCES_NOT_CHECKED`, `SKIN_TYPE_UNKNOWN`, `NO_BUDGET_SET` |
| Why a product is suggested | `MATCHES_SKIN_TYPE`, `SUPPORTS_CONCERN`, `SUPPORTS_GOAL`, `SIMILAR_TO_INTEREST`, `CATEGORY_INTEREST`, `BRAND_INTEREST`, `STORE_LINK`, `SAME_STEP`, `SAME_CATEGORY`, `SAME_BRAND`, `SIMILAR_PRICE`, `BOUGHT_TOGETHER`, `POPULAR`, `FEATURED`, `NEW`, `VIEWED`, `BOUGHT_BEFORE`, `IN_YOUR_ROUTINE`, `FILLS_ROUTINE_STEP` |
| Note of a section | `NOT_MEDICAL_ADVICE`, `NOT_A_COMPATIBILITY_CHECK` |
