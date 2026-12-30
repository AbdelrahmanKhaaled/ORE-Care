# ORÈ CARE — Skin Profile Module API Specification

**Document Version:** 2.0.0  
**Status:** Implemented  
**Date:** 2026-12-29  
**Base Path:** `/api/skin-profile` (also mounted under `/api/v1/skin-profile`)  
**Security:** Master data, the questionnaire and the ingredient search are public. Everything else requires a Bearer JWT access token.  

---

## 1. Overview

The **Skin Profile Module** stores a customer's answers about their skin, the products they own and their privacy choice. It infers nothing.

> **Changed in 2.0.0.** New clients use the versioned questionnaire: `GET /questionnaire`, `GET /details`, `PUT /answers`, `/owned-products`, `/privacy` and `DELETE /data`. Their exact contracts are in [Phase 02 API contracts](../skin-intelligence/phase-02/PHASE_02_API_CONTRACTS.md). Since Phase 03, `DELETE /data` also deletes the customer's [routines](skin-routine.md) and their reminders. Since Phase 04, the notice version is `draft-2026-12-b`, and both `DELETE /data` and withdrawing the permission delete the recorded [activity](recommendations.md). Since Phase 05, `GET /privacy` also returns `activity`, which says whether activity may be recorded ([values](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md#11-changes-to-customer-endpoints)); an answer or date of birth that makes the customer under 18, or removes the age, deletes the recorded activity.
>
> Sections 3–8 below describe the **older endpoints**. Their requests still work, but `skinType`, `questionnaire.ageRange` and `questionnaire.productPreference` **can now be null**. Clients must handle that.

### Data model

The older endpoints use:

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
- `ageRange` and `productPreference` are required when an older client creates a profile. In the database they can be null, because the questionnaire allows "not answered".
- An older update keeps every answer that the older form does not know, such as allergies.

`SkinProfile.latestSessionId` belongs to the Skin Analysis module.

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
| `DELETE` | `/api/skin-profile` | Customer | Delete the profile but keep past analyses. New clients use `DELETE /api/skin-profile/data` |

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

### Values an older client does not know

| Stored answer | Returned as |
|---|---|
| Skin type "not sure" | `skinType: null` |
| Under 18 | `ageRange: null` |
| "No preference", or not answered | `productPreference: null` |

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
4. An update never deletes previous questionnaire responses. They are deleted when the customer deletes the profile, the skin data or the account.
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
