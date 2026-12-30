# Phase 05 — API contracts

For the dashboard, web and mobile teams. Examples use made-up products and customers; some are shortened.

- Base path `/api/v1` (also `/api`). JSON, except the four CSV files.
- Success: `{ "success": true, "message", "data" }`. Error: `{ "success": false, "message", "code", "error": { "code", "message", "details"? }, "errors"? }`. The reason of a 403, 409, 422 or 429 is in `error.details.reason`.
- Every `/admin` request needs an administrator's token: 401 without one, 403 `FORBIDDEN` without the permission. A super administrator has all permissions.
- No request accepts or returns a customer, an answer or an allergy.

## 1. New endpoints

All under `/admin/skin-intelligence`.

| Method and path | Permission |
|---|---|
| `GET /overview` | `PRODUCTS_VIEW` |
| `GET /analytics/recommendations` | `ANALYTICS_VIEW` |
| `GET /analytics/recommendations/products` | `ANALYTICS_VIEW` |
| `GET /analytics/routines` | `ANALYTICS_VIEW` |
| `GET /analytics/questionnaire` | `ANALYTICS_VIEW` |
| `GET /health` | One of `SETTINGS_VIEW`, `SETTINGS_UPDATE`, `SKIN_OPERATIONS_MANAGE` |
| `GET /jobs` | The same |
| `POST /jobs/:id/retry` | `SKIN_OPERATIONS_MANAGE` or `SETTINGS_UPDATE` |
| `GET /exports/catalogue.csv` | `PRODUCTS_VIEW` |
| `GET /exports/recommendations.csv` | `ANALYTICS_VIEW` |
| `GET /exports/recommended-products.csv` | `ANALYTICS_VIEW` |
| `GET /exports/routines.csv` | `ANALYTICS_VIEW` |

Also new, under `/admin/skin-routine`:

| Method and path | Permission |
|---|---|
| `GET /settings` | `SETTINGS_VIEW` or `SETTINGS_UPDATE` |
| `PUT /settings` | `SETTINGS_UPDATE` |

## 2. Period of the analytics

| Query | Rule |
|---|---|
| `from`, `to` | Days such as `2027-01-31`, both included. Send both or neither |
| `interval` | `day` or `week`. Without it: days up to 92 days, weeks for longer periods |

- Without dates: the last 30 days, today included.
- At most **366 days**. All days are **UTC** days.
- Invalid values answer 422 with `errors: [{ "path", "message" }]`.
- The answer repeats the period used: `{ "from", "to", "interval", "timezone": "UTC" }`. Weeks start on Monday; the first and last week hold only the days inside the period.

**Null and zero are different.** `0` means nothing happened. `null` in a series means nothing was recorded yet on that day. `availableFrom` is the first recorded day, or `null` when there is none. A rate is `null` when its denominator is 0. All rates are shares from 0 to 1 with four decimals.

Formulas and sources: [analytics specification](PHASE_05_ANALYTICS_SPEC.md).

## 3. Overview

`GET /overview` takes no filters; everything is counted at the moment of the request.

```json
{
  "countedAt": "2027-01-02T09:00:00.000Z",
  "catalogue": {
    "total": 120, "active": 110, "classified": 60, "faceSkincare": 48, "complete": 30,
    "draft": 80, "pendingReview": 6, "approved": 28, "needsRevision": 6,
    "withdrawn": 5, "withdrawnByErp": 3, "withdrawnBySharedData": 1,
    "routineEligible": 24, "recommendationEligible": 104,
    "missingIngredients": 70, "missingCompatibility": 12, "approvedRules": 9
  },
  "release": {
    "skinRoutine": false,
    "personalizedRecommendations": false,
    "alwaysOn": ["GENERAL_SECTIONS", "BEST_SELLER_ORDER", "OLDER_RECOMMENDATIONS_ENDPOINT", "TOTALS_REFRESH", "SECTION_USE_COUNTING"],
    "gates": {
      "measured": [
        { "code": "APPROVED_ROUTINE_PRODUCTS", "met": true, "value": 24 },
        { "code": "NO_OUTDATED_APPROVALS", "met": false, "value": 5 },
        { "code": "TOTALS_UP_TO_DATE", "met": true, "value": null }
      ],
      "owner": [{ "code": "MOBILE_INTEGRATION" }, { "code": "PRIVACY_NOTICE" }]
    }
  },
  "refresh": { "lastRefreshAt": "2027-01-02T06:00:07.000Z", "nextRunAt": "2027-01-02T12:00:07.000Z", "stale": false, "running": false },
  "retention": { "days": 180, "deletesExpired": false }
}
```

`gates.owner` always has ten codes and no state: the system cannot know whether a decision was made. No request can change the release switches.

## 4. Recommendation analytics

`GET /analytics/recommendations?from=&to=&interval=`

```json
{
  "period": { "from": "2027-01-01", "to": "2027-01-02", "interval": "day", "timezone": "UTC" },
  "currency": "SAR",
  "availableFrom": "2027-01-02",
  "freshness": { "lastRefreshAt": "2027-01-02T06:00:07.000Z", "stale": false, "recalculatedDays": 30 },
  "attribution": { "cartHours": 24, "orderDays": 7, "rule": "LAST_CLICK_SAME_PRODUCT" },
  "totals": {
    "views": 200, "clickedViews": 30, "clicks": 40, "productImpressions": 1600, "cartAdds": 10,
    "orders": 4, "items": 5, "units": 6, "revenue": 540,
    "viewClickRate": 0.15, "productClickRate": 0.025, "cartAddRate": 0.25
  },
  "audiences": [{ "audience": "PERSONAL", "views": 0, "…": 0 }, { "audience": "GENERAL", "…": 0 }, { "audience": "UNKNOWN", "…": 0 }],
  "sections": [
    { "section": "POPULAR", "views": 120, "…": 0, "personal": { "…": 0 }, "general": { "…": 0 },
      "answers": { "shown": 150, "bases": { "SALES": 150 }, "omitted": { "NOT_ENOUGH_DATA": 3 } } }
  ],
  "series": [
    { "start": "2027-01-01", "views": null, "clicks": null, "orders": null, "revenue": null },
    { "start": "2027-01-02", "views": 200, "clicks": 40, "orders": 4, "revenue": 540 }
  ],
  "answers": {
    "availableFrom": "2027-01-02",
    "forYou": { "requests": 100, "personal": 0, "general": 96, "omitted": 4, "generalShare": 1 },
    "exclusions": [{ "reason": "NOT_APPROVED", "count": 420 }]
  },
  "notInterested": 0,
  "coverage": { "activeProducts": 110, "productsWithSales": 60, "productsBoughtTogether": 12, "boughtTogetherShare": 0.1091, "boughtTogetherLinks": 30, "popularityRefreshedAt": "2027-01-02T06:00:07.000Z" }
}
```

- `sections` always has all ten sections. `answers` is `null` for a section that was never asked for.
- An `audience` of `UNKNOWN` holds clicks from before Phase 05, when it was not recorded.
- A `null` count in `exclusions` is below 10, or was hidden to protect one that is.

`GET /analytics/recommendations/products` adds `section`, `sort` (`impressions`, `clicks` (default), `cartAdds`, `purchases`; highest first), `page` (1–500) and `limit` (1–100, default 20):

```json
{
  "period": { "…": "" },
  "items": [{ "product": { "id": "…", "name": "Synthetic Serum", "nameAr": null, "nameEn": "Synthetic Serum", "sku": "QA-1" }, "impressions": 400, "clicks": 12, "clickRate": 0.03, "cartAdds": 3, "purchases": 1 }],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

`purchases` counts orders and belongs to the day of the **click**. `totals.orders` belongs to the day of the **order**. The two are not the same number.

## 5. Routine analytics

`GET /analytics/routines?from=&to=&interval=`

```json
{
  "period": { "…": "" },
  "requests": {
    "availableFrom": "2027-01-02", "attempts": 50, "repeated": 2, "succeeded": 30, "successRate": 0.6,
    "outcomes": [{ "outcome": "PARTIAL", "count": 20 }, { "outcome": "BLOCKED", "count": 15 }, { "outcome": "COMPLETE", "count": 10 }, { "outcome": "NO_ELIGIBLE_PRODUCTS", "count": 5 }],
    "blockedBy": [{ "reason": "ALLERGY_INFORMATION_INSUFFICIENT", "count": 12 }, { "reason": "PROFILE_INCOMPLETE", "count": null }]
  },
  "saved": {
    "availableFrom": "2027-01-02", "total": 34, "customers": 25, "made": 30, "regenerated": 5, "replacements": 4,
    "complete": 11, "partial": 23, "basic": 20, "full": 14,
    "periods": [
      { "period": "MORNING", "routines": 34, "withProducts": 33, "requiredSteps": 100, "filledSteps": 80, "filledShare": 0.8 },
      { "period": "NIGHT", "routines": 34, "withProducts": 30, "requiredSteps": 68, "filledSteps": 51, "filledShare": 0.75 }
    ]
  },
  "series": [{ "start": "2027-01-02", "made": 30, "replacements": 4 }],
  "cart": { "availableFrom": "2027-01-02", "productsAdded": 20 },
  "reminders": { "availableFrom": "2027-01-02", "sent": 40, "failed": 0, "outcomes": [{ "outcome": "SENT", "count": 40 }] },
  "current": { "active": 25, "withReminders": 12, "stale": 11, "staleBecause": [{ "reason": "PRODUCT_INFORMATION_CHANGED", "count": 11 }] }
}
```

`current` is the state at the moment of the request; the period does not apply to it.

## 6. Questionnaire analytics

`GET /analytics/questionnaire?from=&to=&interval=`

```json
{
  "period": { "…": "" },
  "smallCohort": 10,
  "submitted": { "availableFrom": "2027-01-02", "submissions": 60, "customers": 50, "firstTime": 45, "updates": 15 },
  "series": [{ "start": "2027-01-02", "submissions": 60 }],
  "unavailable": [{ "metric": "STARTED", "reason": "NOT_RECORDED" }, { "metric": "COMPLETION_RATE", "reason": "NOT_RECORDED" }, { "metric": "ABANDONMENT_BY_STEP", "reason": "NOT_RECORDED" }],
  "current": {
    "profiles": 200, "complete": 150, "completeShare": 0.75,
    "versions": [{ "version": null, "count": 40 }, { "version": 1, "count": 160 }],
    "missing": [{ "question": "ageRange", "count": 25 }, { "question": "skinType", "count": 0 }, { "question": "sensitivity", "count": null }, { "question": "concerns", "count": null }, { "question": "allergies", "count": 40 }],
    "permission": [{ "status": "GRANTED", "count": 120 }, { "status": "DECLINED", "count": 30 }, { "status": "NOT_ASKED", "count": 50 }]
  }
}
```

A `version` of `null` is the older form. No distribution of answers is offered: how many customers have acne or an allergy is not returned.

## 7. Health and jobs

`GET /health`

```json
{
  "checkedAt": "2027-01-02T09:00:00.000Z",
  "attention": ["TOTALS_STALE", "JOBS_FAILED"],
  "features": { "skinRoutine": false, "personalizedRecommendations": false },
  "refresh": { "lastRefreshAt": "…", "stale": true, "durationMs": 7300, "steps": { "…": 1200 }, "failuresSince": 0, "lastFailureAt": null, "running": false, "interrupted": false, "nextRunAt": "…", "productsWithTotals": 60, "boughtTogetherPairs": 30, "failed": false },
  "queues": [{ "type": "RECOMMENDATION_REFRESH", "waiting": 1, "running": 0, "done": 0, "failed": 0, "cancelled": 0, "overdue": 0, "interrupted": 0 }, { "type": "ROUTINE_REMINDER", "…": 0 }],
  "reminders": { "nextAt": null },
  "analytics": { "sectionsComputedAt": "…", "sectionsLastDay": "2027-01-02", "countersUpdatedAt": "…" },
  "worker": { "paused": false, "polling": true }
}
```

- `attention`: `JOBS_PAUSED`, `TOTALS_STALE`, `REFRESH_FAILING`, `JOBS_FAILED`, `JOBS_OVERDUE`. Empty when all is well.
- `worker` describes the server that answered; others can be configured differently.

`GET /jobs?type=&status=&page=&limit=`: `type` is `RECOMMENDATION_REFRESH` or `ROUTINE_REMINDER`; `status` is `PENDING`, `PROCESSING`, `SUCCEEDED`, `DEAD` or `CANCELLED`. Items: `id`, `type`, `status`, `runAt`, `attempts`, `maxAttempts`, `note`, `retryable`, `updatedAt`, `completedAt`. `note` is an outcome code, or `ERROR`; the text of an error stays in the server log. **What a job contains is never returned**, because it names a customer's routine.

`POST /jobs/:id/retry` answers `{ "message" }`. 404 when the job does not exist or belongs to another part of the shop, such as orders. 409 `JOB_NOT_RETRYABLE` when it has not failed. A reminder keeps its planned time, so one that is too late is skipped.

`POST /admin/recommendations/refresh` starts the refresh, as in Phase 04.

## 8. CSV files

| File | Filters | One row for |
|---|---|---|
| `catalogue.csv` | All filters of the product list, except pages | A product |
| `recommendations.csv` | `from`, `to` | A day, section and audience |
| `recommended-products.csv` | `from`, `to`, `section`, `sort` | A product |
| `routines.csv` | `from`, `to`, `interval` | A figure of the routine page |

- UTF-8 with a byte order mark, comma, line ends CRLF. Names in Arabic and English; days as `2027-01-31`, moments in ISO 8601, both UTC.
- `Content-Disposition: attachment`, `Cache-Control: no-store`. The file name holds the report and the day.
- A cell that starts with `=`, `+`, `-`, `@`, a tab or a line break gets a leading apostrophe, so that a spreadsheet does not run it as a formula. Numbers stay numbers.
- An empty cell in `routines.csv` is a value that is hidden or not known.
- `catalogue.csv` holds at most 10,000 products. More: 422 `EXPORT_TOO_LARGE` with `limit` and `total`; narrow the filters. `recommended-products.csv` holds the first 10,000 in the chosen order.
- Two files at a time per server. More: 429 `EXPORT_BUSY`.
- Each file is noted in the audit log with its filters and number of rows. If that fails, no file is sent.

## 9. Routine settings

`GET /admin/skin-routine/settings` answers `{ "version", "config", "defaults", "updatedAt", "updatedBy" }`. `version` is 0 before the first save.

`PUT` sends the complete configuration:

```json
{ "expectedVersion": 0, "config": { "changesPerDay": 30, "reminderMaxDelayMinutes": 60 } }
```

| Field | Allowed | Meaning |
|---|---|---|
| `changesPerDay` | 5–200 | New routines and replaced products per customer in 24 hours |
| `reminderMaxDelayMinutes` | 15–180 | A reminder later than this is skipped |

409 `STALE_VERSION` when someone else saved first. 422 for other values or unknown fields. Every save is in the audit log.

## 10. Changes to existing dashboard endpoints

No field was removed or renamed.

| Endpoint | Change |
|---|---|
| `GET /admin/products` | New filters `skinTypeId`, `routineStepId`, `withdrawnBy` (`ANY`, `ERP_IDENTITY`, `SHARED_DATA`, `PRODUCT_EDIT`) and `excludedBecause`. They can be combined with all earlier ones |
| `PUT /admin/skin-routine/template` | Allowed with `ROUTINE_TEMPLATE_PUBLISH` **or**, as before, `PRODUCT_INTELLIGENCE_APPROVE` |
| `GET /admin/skin-routine/coverage` | New `structures[]` (`complexity`, `carePath`, `slots[]`, `gaps[]`) and, per step, counts by review state and by reason |
| `POST /admin/skin-routine/preview` | `profile` accepts `allergiesUnknown` and `personalization` (`GRANTED` or `DECLINED`). New `outcome` `BLOCKED` with `blockedBy[]` |
| `POST /admin/recommendations/preview` | Accepts `viewer` (`CUSTOMER` or `GUEST`) and the same two profile fields. New: `synthetic`, `viewer`, `settingsVersion`, `limits`, `missing[]`, `fallback`, `excludedByReason[]` |
| `GET /admin/recommendations/status` | `refresh` also has `stale`, `durationMs`, `steps`, `failuresSince`, `lastFailureAt`, `interrupted` |
| `POST /admin/recommendations/refresh` | Also allowed with `SKIN_OPERATIONS_MANAGE` |
| `GET /admin/audit-logs` | New filter `area=SKIN_INTELLIGENCE` |

## 11. Changes to customer endpoints

Only additions.

| Endpoint | Change |
|---|---|
| `GET /recommendations/home`, `/products/:id`, `/sections/:section` | New field `activity`: whether what the customer does may be recorded. `null` for guests and while the feature is not released |
| `GET /skin-profile/privacy` | New field `activity`, with the same values |
| `POST /recommendations/events` | Same request and answer. For customers without permission nothing is linked to them |
| `PUT /recommendations/feedback/:productId` | 409 has a new reason, `AGE_RESTRICTED` |

| `activity` | Meaning | What to show |
|---|---|---|
| `ALLOWED` | Adult, agreed to the current notice | Everything |
| `AGE_RESTRICTED` | Under 18, or the age is not known | No "Not interested" and no history. Do not ask for permission to record activity |
| `NOT_ALLOWED` | No choice yet, or declined | The question for permission |
| `NOTICE_OUTDATED` | Agreed to an earlier notice | The current notice. Agree with `PUT /skin-profile/privacy` `{ "granted": true, "noticeVersion": "…" }` |

`personalization` can be `ON` together with `AGE_RESTRICTED`: the customer agreed, but the age is not known or under 18.

**Send `PRODUCT_VIEW` only when `activity` is `ALLOWED`.** The server refuses it in any case.

## 12. Compatibility

- Phase 05 adds **no** further breaking change for the mobile app. An app that does not know `activity` keeps working.
- The breaking change of Phase 02 stays: an app must accept `null` for `skinType`, `ageRange`, `productPreference` and `confidenceScore`, and an empty `metrics`. The earlier invented values were not restored. See [Phase 03, mobile app](../phase-03/PHASE_03_API_CONTRACTS.md#10-mobile-app).
- Accept codes you do not know. More can be added.
