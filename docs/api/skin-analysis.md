# ORÈ CARE — Skin Analysis Module (Mock AI) API Specification

**Document Version:** 1.0.0  
**Status:** Implemented (Mock AI)  
**Date:** 2026-09-28  
**Base Path:** `/api/skin-analysis` (also mounted under `/api/v1/skin-analysis`)  
**Security:** Bearer JWT access token required on all endpoints  

---

## 1. Overview

Authenticated customers submit a skin image **URL** and receive a skin analysis result.

This release uses a **deterministic mock analyzer**. The module does not include:

- real AI models, machine learning, external AI APIs, image processing or computer vision
- file upload, storage services or cloud providers (image URLs only; the image is never downloaded)
- product recommendations (the response contains an empty `recommendations` placeholder)

### Data model (existing tables only)

The schema names differ from the original spec (`SkinAnalysisSession` / `SkinAnalysisResult`). The actual models are:

| Model | Usage |
|---|---|
| `AiAnalysisSession` | One analysis. Uses `status` (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`), `provider`, `modelVersion`, `headlineGoal`, `reportSummary`, `rawOutput` (JSON), `errorMessage`, `startedAt` and `completedAt` |
| `AiAnalysisMetric` | Per-metric scores (`HYDRATION`, `BRIGHTNESS`, `PORES`, `SENSITIVITY`, `TEXTURE`), 0–100 |
| `SkinProfile` | Analysis input (current questionnaire). `latestSessionId` is set on success |
| `SkinQuestionnaireResponse` | Each session references one response (`questionnaireResponseId` is required and **unique**) |
| `SkinType`, `SkinConcern` | Active master data the analyzer chooses from |
| `User` | Session owner |

How the schema constraints are handled:

- **Image URL.** There is no `imageUrl` column, so the URL is stored in `rawOutput.imageUrl`.
- **Result.** The skin type, concerns and confidence score are stored in `rawOutput.result`. The metric scores go in `AiAnalysisMetric`, and the headline and summary go in `headlineGoal` and `reportSummary`.
- **Recommendations.** `AiRecommendation` exists but belongs to the Recommendation module, so this module does not write to it.
- **Questionnaire response.** Every session needs its own questionnaire response, so **a skin profile is required** before starting an analysis:
  - The first analysis links to the profile's current response.
  - If that response is already used by an earlier analysis, the service first copies it (same answers and selections) into a new response inside the same transaction.

---

## 2. Endpoints Summary

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/skin-analysis` | Start an analysis from an image URL |
| `GET` | `/api/skin-analysis` | Current user's analysis history (paginated) |
| `GET` | `/api/skin-analysis/:id` | Details of one analysis (owner only) |

---

## 3. Mock AI Flow

```
POST /api/skin-analysis { imageUrl }
  1. Validate imageUrl (http/https URL, max 2048 chars)
  2. Load user's SkinProfile            -> 400 if missing
  3. TX: [copy questionnaire response if already used]
         create AiAnalysisSession (status=PROCESSING, startedAt, rawOutput={imageUrl})
  4. Load active SkinTypes / SkinConcerns (candidates)
  5. analyzer.analyze({ imageUrl, skinTypes, concerns })
       - failure -> session FAILED (errorMessage stored internally), returned with result=null
  6. TX: session COMPLETED (headlineGoal, reportSummary, rawOutput.result, completedAt)
         + AiAnalysisMetric rows
         + SkinProfile.latestSessionId = session.id
       - failure -> TX rolled back, session marked FAILED, 500
  7. Return analysis details (201)
```

### `mockSkinAnalyzer`

The mock hashes the trimmed image URL with SHA-256 and derives every value from the digest bytes. As long as the candidate lists stay the same, the same URL always produces the same result.

| Output | Rule |
|---|---|
| `skinType` | One of the active skin types |
| `concerns` | 1–3 distinct active concerns (0 if none exist) |
| `confidenceScore` | 0.70–0.98 |
| `metrics` | Score 40–100 for each `AiMetricType` |
| `headlineGoal` | Derived from the lowest metric (e.g. `Boost hydration`) |
| `summary` | Short sentence built from the skin type and concerns |

### Replacing the mock

The service depends only on the `SkinAnalyzer` interface (`skin-analysis.types.ts`):

```ts
interface SkinAnalyzer {
  readonly provider: string;      // stored in AiAnalysisSession.provider
  readonly modelVersion: string;  // stored in AiAnalysisSession.modelVersion
  analyze(input: SkinAnalyzerInput): Promise<SkinAnalyzerOutput>;
}
```

To switch providers, pass a different implementation to `createSkinAnalysisModule({ database, analyzer })`. The service, routes and storage need no changes.

---

## 4. Start Analysis — `POST /api/skin-analysis`

### Request

```json
{ "imageUrl": "https://cdn.orecare.com/uploads/selfie-001.jpg" }
```

### Response `201`

```json
{
  "success": true,
  "message": "Skin analysis created successfully",
  "data": {
    "id": "01923f10-7a2b-7c00-8000-000000000001",
    "imageUrl": "https://cdn.orecare.com/uploads/selfie-001.jpg",
    "status": "COMPLETED",
    "createdAt": "2026-09-28T12:00:00.000Z",
    "startedAt": "2026-09-28T12:00:00.000Z",
    "completedAt": "2026-09-28T12:00:00.120Z",
    "result": {
      "skinType": { "id": "0192...", "code": "COMBINATION", "name": "Combination" },
      "concerns": [
        { "id": "0192...", "code": "PORES", "name": "Pores" },
        { "id": "0192...", "code": "REDNESS", "name": "Redness" }
      ],
      "confidenceScore": 0.87,
      "metrics": [
        { "metric": "HYDRATION", "score": 54 },
        { "metric": "BRIGHTNESS", "score": 81 },
        { "metric": "PORES", "score": 67 },
        { "metric": "SENSITIVITY", "score": 92 },
        { "metric": "TEXTURE", "score": 73 }
      ],
      "headlineGoal": "Boost hydration",
      "summary": "Your skin appears combination with signs of pores, redness.",
      "recommendations": []
    }
  }
}
```

If the analyzer fails, the response is still `201`, with `"status": "FAILED"` and `"result": null`.

---

## 5. History — `GET /api/skin-analysis`

Query parameters: `page` (default 1) and `limit` (default 20, max 100). Items are sorted newest first.

```json
{
  "success": true,
  "message": "Skin analyses retrieved successfully",
  "data": {
    "items": [
      {
        "id": "01923f10-7a2b-7c00-8000-000000000001",
        "imageUrl": "https://cdn.orecare.com/uploads/selfie-001.jpg",
        "status": "COMPLETED",
        "createdAt": "2026-09-28T12:00:00.000Z"
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

---

## 6. Details — `GET /api/skin-analysis/:id`

Returns the same shape as the `POST` response. Message: `Skin analysis retrieved successfully`.

If the analysis belongs to another user, the response is `404`, the same as for an analysis that does not exist, so other users' analyses are not revealed.

---

## 7. Security

- Every route requires the `authenticate` middleware.
- Sessions are always created for the token's user. History is filtered by that user, and details are checked for ownership.
- Internal fields are never returned: `userId`, `provider`, `modelVersion`, `rawOutput`, `errorMessage`, `questionnaireResponseId`.

---

## 8. Errors

| Status | Code | When |
|---|---|---|
| 400 | `BAD_REQUEST` | User has no skin profile |
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 404 | `NOT_FOUND` | Analysis does not exist or belongs to another user |
| 409 | `CONFLICT` | Concurrent start collided on the same questionnaire response; retry |
| 422 | `VALIDATION_ERROR` | Missing or invalid `imageUrl`, non-http(s) protocol, URL > 2048 chars, invalid UUID, invalid pagination |
| 500 | `INTERNAL_ERROR` | Result could not be stored (session marked `FAILED`) |
