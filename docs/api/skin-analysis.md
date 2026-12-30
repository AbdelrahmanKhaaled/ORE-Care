# ORÈ CARE — Skin Analysis Module API Specification

**Document Version:** 2.0.0  
**Status:** Implemented (questionnaire summary)  
**Date:** 2026-12-29  
**Base Path:** `/api/skin-analysis` (also mounted under `/api/v1/skin-analysis`)  
**Security:** Bearer JWT access token required on all endpoints  

---

## 1. Overview

A skin analysis is a summary of what the customer answered in the skin questionnaire. It uses no AI and no image, and it is not a medical diagnosis. Nothing is measured, scored, detected or guessed.

> **Changed in 2.0.0.** The analyzer that produced scores from a hash of the image URL was deleted. `confidenceScore` is now always `null` and `metrics` always empty, also for older analyses. `skinType` can be `null`. The new `assessment` object describes every answer and its status. The full response is in [Phase 02 API contracts](../skin-intelligence/phase-02/PHASE_02_API_CONTRACTS.md).

---

## 2. Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/skin-analysis` | Create a summary of the current answers |
| `GET` | `/api/skin-analysis` | Own analyses, newest first (`page` ≥ 1, `limit` 1–100, default 20) |
| `GET` | `/api/skin-analysis/:id` | One own analysis |
| `DELETE` | `/api/skin-analysis/:id` | Delete one own analysis; the profile stays |

`POST` accepts `{ "imageUrl": "https://…" }` for older clients. The field is optional, is stored and returned, and has no effect. The image is never downloaded.

---

## 3. How it works

- `skin-assessment.ts` is a pure function of the stored answers. Identical answers give an identical result.
- Every analysis keeps the set of answers it was made from. Later changes to the profile do not change it.
- Older analyses are described again from their stored answers. Their stored scores are kept but never read.
- Stored with new analyses: `provider = questionnaire`, `modelVersion = answers-v1`.

---

## 4. Security

- Analyses are created and listed for the token's user only. Another user's analysis is reported as `404`.
- Never returned: `userId`, `provider`, `modelVersion`, `rawOutput`, `errorMessage`, `questionnaireResponseId`.

---

## 5. Errors

| Status | Code | When |
|---|---|---|
| 400 | `BAD_REQUEST` | The user has no skin profile |
| 401 | `UNAUTHORIZED` | Missing or invalid token |
| 404 | `NOT_FOUND` | The analysis does not exist or belongs to another user |
| 422 | `VALIDATION_ERROR` | Invalid `imageUrl`, id or pagination |
