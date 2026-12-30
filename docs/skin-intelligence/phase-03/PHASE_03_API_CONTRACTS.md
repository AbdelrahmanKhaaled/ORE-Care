# Phase 03 — API contracts

For the web and mobile teams. The examples are real answers of the isolated QA API with synthetic products; long parts are shortened.

- Base path `/api/v1` (also `/api`). JSON only.
- Success: `{ "success": true, "message": "…", "data": … }`.
- Error: `{ "success": false, "message": "…", "code": "…", "error": { "code", "message", "details"? }, "errors"? }`. A 409 has `error.details.reason`. A 422 has `errors: [{ "path", "message" }]`.
- Every `/routines` endpoint needs a customer's Bearer token and acts on that customer. Another customer's routine answers 404.
- Texts come as `{ "code", "textEn", "textAr" }`. Show the text. Do not build your own from the code.

## 1. Overview

| Method and path | Access | Status |
|---|---|---|
| `POST /routines` | Customer | New |
| `GET /routines/current` | Customer | New |
| `GET /routines`, `GET /routines/:id`, `DELETE /routines/:id` | Customer | New |
| `PUT /routines/:id/schedule` | Customer | New |
| `POST /routines/:id/activate`, `POST /routines/:id/archive` | Customer | New |
| `POST /routines/:id/cart` | Customer | New |
| `GET /routines/:id/steps/:stepId/alternatives` | Customer | New |
| `PATCH /routines/:id/steps/:stepId` | Customer | New |
| `/admin/skin-routine/*` | Admin permission | New (§8) |
| `/admin/product-intelligence/*` | As before | New product field `generalCare` (§9) |
| `DELETE /skin-profile/data` | Customer | Now also deletes routines and their reminders |
| `GET /notifications` | Customer | Can now contain type `ROUTINE`, which existed but was never sent |

No existing request or response field was removed or changed.

## 2. Make a routine

```http
POST /api/v1/routines
Idempotency-Key: 6f0f6d1c-5a0e-4a53-9c43-1f1f0c2b7a10
{ "useOwnedProducts": true }
```

- The body may be `{}`. `useOwnedProducts` defaults to `true`.
- Send one new `Idempotency-Key` (UUID) per tap and the same one on every retry. A repeated request returns the first routine with `Idempotency-Replayed: true`.

| Status | `outcome` | `routine` | What to do |
|---|---|---|---|
| 201 | `COMPLETE` or `PARTIAL` | The new routine, now in use | Show it. Empty steps explain themselves |
| 200 | `COMPLETE` or `PARTIAL` | The routine of the first request | Same |
| 200 | `BLOCKED` | `null` | Show `reasons` and lead to the skin profile |
| 200 | `NO_ELIGIBLE_PRODUCTS` | `null` | Show `reasons` |

`BLOCKED` and `NO_ELIGIBLE_PRODUCTS` are not errors. A routine the customer already has stays in use.

```json
{
  "outcome": "BLOCKED",
  "reasons": [
    {
      "code": "NO_PROFILE",
      "textEn": "Answer the skin questionnaire first.",
      "textAr": "أجب عن استبيان البشرة أولًا."
    }
  ],
  "routine": null
}
```

## 3. The routine

`GET /routines/current` returns `{ "routine": Routine | null, "readiness": { "canGenerate", "reasons" } }`. Show the "create" button only when `canGenerate` is true.

```json
{
  "routine": {
    "id": "01a2c21d-f498-7200-b682-f880583ea603",
    "version": 1,
    "isActive": true,
    "status": "COMPLETE",
    "state": {
      "status": "CURRENT",
      "reasons": []
    },
    "createdAt": "2026-12-29T14:04:32.796Z",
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
        "code": "SKIN_TYPE_UNKNOWN",
        "textEn": "You are not sure about your skin type, so we only used products meant for every skin type.",
        "textAr": "لست متأكدًا من نوع بشرتك، لذلك استخدمنا فقط المنتجات المخصصة لجميع أنواع البشرة."
      }
    ],
    "cost": {
      "currency": "SAR",
      "estimated": 180,
      "current": 180,
      "budget": 300,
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
            "id": "01a2c21d-f498-7200-b682-fc2001f2c6ff",
            "order": 1,
            "code": "CLEANSER",
            "nameEn": "Cleanser",
            "nameAr": "غسول",
            "isRequired": true,
            "status": "SELECTED",
            "unavailable": null,
            "product": {
              "id": "01a2c21d-e6cf-72a8-afe3-2a8da9dfeb2e",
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
                "code": "SUITS_ALL_SKIN_TYPES",
                "textEn": "Meant for all skin types",
                "textAr": "مخصص لجميع أنواع البشرة"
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
          }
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

| Field | Notes |
|---|---|
| `version` | Send back as `expectedVersion` |
| `status` | `COMPLETE`, or `PARTIAL` when a required step is empty |
| `state.status` | `CURRENT`, `OUTDATED`, `NEEDS_REVIEW`, `ARCHIVED`; see below |
| `basedOn` | For support only |
| `cost.estimated`, `cost.current` | Products to buy, when it was made and today. `current` is null for an earlier routine |
| `steps[].order` | Position in the structure. It can skip numbers; count the steps yourself when showing them |
| `steps[].product` | Null when the step is empty; then `unavailable` has the reason |
| `steps[].isOwned` | The customer has it, so it is not bought |
| `steps[].usage.status` | `CURRENT`, `HISTORICAL` (earlier routine), `WITHDRAWN` (instructions are null) |
| `steps[].usage.warnings*`, `cautions` | Always show them, in every state |
| `steps[].canChooseDays` | Offer days only when true |
| `scheduledDays` | 0 is Sunday. Null means the customer has not chosen |

| State | What the app must do |
|---|---|
| `CURRENT` | Show it |
| `OUTDATED` | Show it with `state.reasons`, and offer a new one |
| `NEEDS_REVIEW` | Say clearly that it must not be followed for now. Hide buying and swapping. Offer a new one when `canGenerate` |
| `ARCHIVED` | Show it as an earlier routine |

**Never show a score, a percentage or a promise of results.** The API sends none.

`GET /routines?page=1&limit=20` returns `items` with `id`, `isActive`, `status`, `createdAt` and `stepCount`, and `pagination`. The limit is 50 at most. `GET /routines/:id` returns one `Routine`.

## 4. Other products

`GET /routines/:id/steps/:stepId/alternatives` returns at most 10, best first:

```json
{
  "items": [
    {
      "product": {
        "id": "01a2c21d-e7fb-7580-b0d9-290b636e9368",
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
          "code": "SUITS_ALL_SKIN_TYPES",
          "textEn": "Meant for all skin types",
          "textAr": "مخصص لجميع أنواع البشرة"
        }
      ],
      "frequency": "DAILY",
      "appliesTo": [
        {
          "applyTo": "SAME_PRODUCT",
          "routineCost": 170
        },
        {
          "applyTo": "STEP",
          "routineCost": 210
        }
      ]
    }
  ]
}
```

Offer only the scopes in `appliesTo`. `SAME_PRODUCT` changes the morning and evening step together. `routineCost` is what the customer would then have to buy in total.

```http
PATCH /api/v1/routines/:id/steps/:stepId
{ "expectedVersion": 1, "productId": "uuid", "applyTo": "SAME_PRODUCT" }
```

The answer is **a new routine with a new `id`**. The old one becomes history. Replace the routine you hold.

## 5. Times, days and reminders

```http
PUT /api/v1/routines/:id/schedule
{
  "expectedVersion": 1,
  "morningTime": "07:30", "eveningTime": null, "timezone": "Asia/Riyadh",
  "remindersEnabled": true,
  "steps": [{ "stepId": "uuid", "days": [1, 4] }]
}
```

- All fields except `steps` are required. A step that is left out keeps its days; `[]` clears them.
- Reminders need a time and an IANA time zone, otherwise 422.
- Days that go against the approved frequency answer 422 with the path `steps.0.days`.

A reminder is a normal notification: `type: "ROUTINE"`, `data: { "event": "ROUTINE_REMINDER", "routineId", "period" }`. Open the routine page. Never add product names or skin information to it.

## 6. Cart

`POST /routines/:id/cart` with `{}` adds every product once, or only those of `{ "stepIds": ["uuid"] }`. It returns `items: [{ "productId", "outcome" }]` and the `cart`.

Outcomes: `ADDED`, `ALREADY_IN_CART`, `ALREADY_OWNED`, `OUT_OF_STOCK`, `UNAVAILABLE`. A product already in the cart is not added again. Prices and stock are decided by the cart.

## 7. Errors

| Status | `reason` | Meaning | What to do |
|---|---|---|---|
| 401 | | Not signed in | Sign in |
| 404 | | Unknown, deleted or someone else's | Reload |
| 409 | `STALE_VERSION` | Changed on another device | Reload, let the customer try again |
| 409 | `ROUTINE_NOT_ACTIVE` | It is an earlier routine | Reload |
| 409 | `ROUTINE_OUTDATED` | The answers changed since | Offer a new routine |
| 409 | `ROUTINE_NEEDS_REVIEW` | A check no longer passes | Reload and show the state |
| 409 | `ALTERNATIVE_NOT_AVAILABLE` | The product no longer fits | Reload the alternatives |
| 409 | `GENERATION_CONFLICT` | Things kept changing | Try again |
| 409 | `IDEMPOTENCY_KEY_CONFLICT` | The same key with another body | Use a new key |
| 422 | | Invalid input | Show `errors` |
| 429 | `ROUTINE_LIMIT` | 30 new routines and swaps in 24 hours | Try tomorrow |

`POST /routines/:id/activate` and `/archive` take `{ "expectedVersion" }`. An earlier routine can be used again only when it still passes every check and the answers are the same.

## 8. Dashboard

| Method and path | Permission |
|---|---|
| `GET /admin/skin-routine/template` | `PRODUCTS_VIEW` |
| `GET /admin/skin-routine/template/versions`, `/versions/:version` | `PRODUCTS_VIEW` |
| `POST /admin/skin-routine/preview` | `PRODUCTS_VIEW` |
| `PUT /admin/skin-routine/template` | `PRODUCT_INTELLIGENCE_APPROVE` |

- `PUT` takes `{ "expectedVersion", "config", "note"? }`, saves a new version and writes `ROUTINE_TEMPLATE_SAVED` to the audit log. An outdated version answers 409 `STALE_VERSION`. Problems answer 422 with paths such as `morning.steps.2`.
- `POST /preview` takes a made-up `profile` and optionally an unsaved `config`. It stores nothing and cannot name a real customer. This is the only place that returns scores and the reasons why products were left out.

## 9. Product Intelligence

`generalCare`: `UNKNOWN` (default), `SUITABLE` or `NOT_SUITABLE`. It is a safety field: changing it ends an approval. It is optional and does not count towards completeness, so approved products stay approved. Until it is `SUITABLE`, customers under 18 or of unknown age do not get the product.

## 10. Mobile app

The mobile source is not in this repository. **Nothing was tested on a device.**

### Still needed from Phase 02

Phase 02 made values nullable that older apps expect to be filled. Phase 03 changes nothing about this.

| Endpoint | Field | Can now be |
|---|---|---|
| `GET /skin-profile` | `skinType` | null |
| | `questionnaire.ageRange` | null |
| | `questionnaire.productPreference` | null |
| `/skin-analysis` | `result.skinType` | null |
| | `result.confidenceScore` | always null |
| | `result.metrics` | always `[]` |

The app must accept these values, show no score or percentage, and show no AI, camera or face-scan wording.

### Why no new API version was added

- An app that is already installed cannot react to a version or capability it does not know. It would still receive the null.
- Sending invented values to older apps instead was ruled out.
- The API has no way to know the app's version, and there is no setting that forces an update.

So the protection is the order of release, not the API:

1. Publish an app version that accepts the values above. It also works with the current production API, because null is only an additional case.
2. Wait until enough customers have it, or make the update compulsory. **The mobile team must confirm how.**
3. Deploy the database change and backend of Phases 01 to 03.
4. Deploy the dashboard and storefront.
5. Add the routine to the app with the endpoints above. This can come later: an app that does not call `/routines` is not affected by them.

Customers who keep an old app can meet null only after they answer "not sure", are under 18 or skip a question in the new questionnaire. `confidenceScore` and `metrics` are empty for everyone as soon as the backend is deployed.
