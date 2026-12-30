# ORÈ CARE — Skin Routine Module API Specification

**Document Version:** 1.1.0  
**Status:** Implemented  
**Date:** 2026-12-29  
**Base Path:** `/api/routines` (also mounted under `/api/v1/routines`)  
**Security:** Bearer JWT access token. Every endpoint acts on the token's customer.  

The module makes morning and evening routines from a customer's skin profile and approved product data, with fixed rules. No AI and no outside service is used.

| Method and path | Purpose |
|---|---|
| `POST /routines` | Make a routine and use it |
| `GET /routines/current` | The routine in use, and whether a new one can be made |
| `GET /routines` | All routines, newest first |
| `GET /routines/:id` | One routine |
| `DELETE /routines/:id` | Delete a routine |
| `PUT /routines/:id/schedule` | Times, days and reminders |
| `POST /routines/:id/activate` | Use an earlier routine again |
| `POST /routines/:id/archive` | Stop using the routine |
| `POST /routines/:id/cart` | Add its products to the cart |
| `GET /routines/:id/steps/:stepId/alternatives` | Other products for a step |
| `PATCH /routines/:id/steps/:stepId` | Use another product |

> **Changed in 1.1.0 (Phase 04).**
>
> - While the server setting `SKIN_ROUTINE_ENABLED` is not `true`, every request except `DELETE /routines/:id` answers 403 `FEATURE_NOT_AVAILABLE`. Ask `GET /features` first.
> - `POST /routines/:id/cart` accepts `scope` (`ALL` or `REQUIRED`) and, together with `stepIds`, `includeOwned`.
> - New for the dashboard: `GET /coverage`. See [Phase 04 API contracts](../skin-intelligence/phase-04/PHASE_04_API_CONTRACTS.md#6-changes-to-existing-endpoints).

Administration (`/api/admin/skin-routine`): `GET /settings`, `PUT /settings`, `GET /coverage`, `GET /template`, `GET /template/versions`, `GET /template/versions/:version`, `PUT /template`, `POST /preview`.

- Since Phase 05: settings, more detail in coverage and preview, and a permission of its own for publishing. See [Phase 05 API contracts](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md#9-routine-settings)
- Requests, responses and errors: [Phase 03 API contracts](../skin-intelligence/phase-03/PHASE_03_API_CONTRACTS.md)
- Rules and scoring: [Routine engine specification](../skin-intelligence/phase-03/PHASE_03_ROUTINE_ENGINE_SPEC.md)
