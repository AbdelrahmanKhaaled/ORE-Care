# ORÈ CARE — Skin Profile Module API Specification

**Document Version:** 1.0.0  
**Status:** Implemented  
**Date:** 2026-09-28  
**Base Path:** `/api/skin-profile` (also mounted under `/api/v1/skin-profile`)  
**Security:** Master-data endpoints are public. Profile endpoints require a Bearer JWT access token.  

---

## 1. Overview

The **Skin Profile Module** stores a customer's skin preferences and questionnaire answers. That is all it does.

Out of scope by design: AI analysis, image processing, product recommendations, machine learning.

### Data model

No new tables were created. The module uses the existing schema:

| Model | Purpose |
|---|---|
| `SkinType` | Master data (active records only are exposed) |
| `SkinConcern` | Master data |
| `BeautyGoal` | Master data |
| `SkinQuestionnaireResponse` | One questionnaire submission: `skinTypeId`, `ageRange`, `productPreference`, `submittedAt` |
| `QuestionnaireResponseConcern` | Selected concerns for a response |
| `QuestionnaireResponseGoal` | Selected goals for a response |
| `SkinProfile` | One per user (`userId @unique`), pointing to the current response via `currentResponseId` |

In the schema, the skin type, concerns and goals live on `SkinQuestionnaireResponse`, not on `SkinProfile`. As a result:

- Creating a profile creates a questionnaire response and then the `SkinProfile` that points to it.
- Updating a profile creates a **new** questionnaire response and moves `currentResponseId` to it. Previous responses are kept as history. Old selections are no longer part of the profile, so they are effectively replaced.
- `ageRange` and `productPreference` are required columns on the response, so they are required on create.

`SkinProfile.latestSessionId` belongs to the future Skin Analysis feature. This module does not read it or write it.

---

## 2. Endpoints Summary

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/skin-profile/skin-types` | Public | Active skin types |
| `GET` | `/api/skin-profile/concerns` | Public | Active skin concerns |
| `GET` | `/api/skin-profile/goals` | Public | Active beauty goals |
| `GET` | `/api/skin-profile` | Customer | Get own profile (empty state if none) |
| `POST` | `/api/skin-profile` | Customer | Create own profile |
| `PATCH` | `/api/skin-profile` | Customer | Update own profile |

Profile endpoints always act on the authenticated user, and no route accepts a user id. A user can therefore never read or change another user's profile.

---

## 3. Master Data

Master data is sorted by `sortOrder` ascending, then `name`.

### `GET /api/skin-profile/skin-types`

```json
{
  "success": true,
  "message": "Skin types retrieved successfully",
  "data": [
    { "id": "0192...", "code": "OILY", "name": "Oily", "description": "Shiny skin with enlarged pores", "iconUrl": null }
  ]
}
```

### `GET /api/skin-profile/concerns`

Same shape as skin types (`id`, `code`, `name`, `description`, `iconUrl`). Message: `Skin concerns retrieved successfully`.

### `GET /api/skin-profile/goals`

```json
{
  "success": true,
  "message": "Beauty goals retrieved successfully",
  "data": [{ "id": "0192...", "code": "GLOW", "name": "Glow" }]
}
```

`BeautyGoal` has no `description` or `iconUrl` columns, so the response does not include them.

---

## 4. Profile Response Shape

```json
{
  "success": true,
  "message": "Skin profile retrieved successfully",
  "data": {
    "exists": true,
    "skinType": { "id": "0192...", "code": "OILY", "name": "Oily", "description": "...", "iconUrl": null },
    "concerns": [
      { "id": "0192...", "code": "ACNE", "name": "Acne", "description": "...", "iconUrl": null }
    ],
    "goals": [{ "id": "0192...", "code": "GLOW", "name": "Glow" }],
    "questionnaire": {
      "ageRange": "AGE_25_35",
      "productPreference": "NATURAL",
      "submittedAt": "2026-09-28T12:00:00.000Z"
    },
    "createdAt": "2026-09-28T12:00:00.000Z",
    "updatedAt": "2026-09-28T12:00:00.000Z"
  }
}
```

### Empty state

If the user has no profile yet, `GET /api/skin-profile` returns `200` with:

```json
{
  "exists": false,
  "skinType": null,
  "concerns": [],
  "goals": [],
  "questionnaire": null,
  "createdAt": null,
  "updatedAt": null
}
```

---

## 5. Create Profile — `POST /api/skin-profile`

### Request body

```json
{
  "skinTypeId": "0192...",
  "concernIds": ["0192...", "0192..."],
  "beautyGoalIds": ["0192..."],
  "ageRange": "AGE_25_35",
  "productPreference": "NATURAL"
}
```

| Field | Type | Rules |
|---|---|---|
| `skinTypeId` | UUID | Required; must be an active skin type |
| `concernIds` | UUID[] | Required; 0–10 items, no duplicates, all active |
| `beautyGoalIds` | UUID[] | Required; 0–10 items, no duplicates, all active |
| `ageRange` | enum | `AGE_18_25` \| `AGE_25_35` \| `AGE_35_PLUS` |
| `productPreference` | enum | `NATURAL` \| `PREMIUM` \| `SIMPLE_ROUTINE` |

The response is `201` with the profile shape from section 4. Message: `Skin profile created successfully`.

If a profile already exists, the response is `409`, telling the client to use `PATCH` instead.

---

## 6. Update Profile — `PATCH /api/skin-profile`

All fields are optional, but at least one must be provided. Each field follows the same rules as on create.

- Omitted fields keep their current values.
- A provided `concernIds` or `beautyGoalIds` array **replaces** the whole previous selection. An empty array clears it.
- The update runs in one Prisma transaction that creates the new response and repoints the profile.

```json
{ "concernIds": ["0192..."], "ageRange": "AGE_35_PLUS" }
```

The response is `200` with the profile shape. Message: `Skin profile updated successfully`.

If no profile exists, the response is `404`, telling the client to use `POST` first.

---

## 7. Business Rules

1. Only one profile per user, enforced by `SkinProfile.userId @unique`. A concurrent duplicate create (P2002) is mapped to `409`.
2. The skin type, concerns and goals must exist and be active. Otherwise the response is `400` with `details.invalidIds`.
3. Relation changes (response, response concerns, response goals, profile pointer) run inside a single Prisma transaction.
4. Previous questionnaire responses are never deleted, so history is preserved.
5. Internal identifiers (`userId`, profile `id`, `currentResponseId`, `latestSessionId`) are not exposed.

---

## 8. Errors

| Status | Code | When |
|---|---|---|
| 400 | `BAD_REQUEST` | Referenced skin type, concern or goal does not exist or is inactive |
| 401 | `UNAUTHORIZED` | Missing or invalid token on profile endpoints |
| 404 | `NOT_FOUND` | `PATCH` before a profile exists |
| 409 | `CONFLICT` | `POST` when a profile already exists |
| 422 | `VALIDATION_ERROR` | Invalid UUID, missing field, duplicate ids, >10 selections, invalid enum, empty `PATCH` body |

Example `400`:

```json
{
  "success": false,
  "code": "BAD_REQUEST",
  "message": "Some selected skin concerns do not exist or are inactive",
  "error": { "details": { "invalidIds": ["0192..."] } }
}
```
