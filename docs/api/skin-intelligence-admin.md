# Skin intelligence administration

Dashboard endpoints under `/api/v1/admin/skin-intelligence` (also `/api/admin/skin-intelligence`), new in December 2026. They return totals only, never a customer, an answer or an allergy.

| Method and path | Purpose | Permission |
|---|---|---|
| `GET /overview` | Catalogue, release state, last refresh | `PRODUCTS_VIEW` |
| `GET /analytics/recommendations`, `/analytics/recommendations/products` | Use of the recommendation sections | `ANALYTICS_VIEW` |
| `GET /analytics/routines`, `/analytics/questionnaire` | Use of routines and the questionnaire | `ANALYTICS_VIEW` |
| `GET /health`, `GET /jobs` | Refresh, queues, freshness | `SETTINGS_VIEW`, `SETTINGS_UPDATE` or `SKIN_OPERATIONS_MANAGE` |
| `POST /jobs/:id/retry` | Queue a failed job again | `SKIN_OPERATIONS_MANAGE` or `SETTINGS_UPDATE` |
| `GET /exports/{catalogue,recommendations,recommended-products,routines}.csv` | Reports | `PRODUCTS_VIEW` for the catalogue, otherwise `ANALYTICS_VIEW` |

- Requests, answers, limits and errors: [Phase 05 API contracts](../skin-intelligence/phase-05/PHASE_05_API_CONTRACTS.md)
- What each number means: [analytics specification](../skin-intelligence/phase-05/PHASE_05_ANALYTICS_SPEC.md)
