# Phase 02 — Implementation report

For the project owner's technical team. State of 29 December 2026: branch `main`, based on commit `4188409`, nothing committed.

**Implementation: GO. Release to customers: NO-GO** until the [release conditions](#release-conditions) are met.

## Phase 01 closure

| Item | Result |
|---|---|
| A1 Database | All 25 migrations rehearsed on a dedicated container on port 3319. Port 3317 was never used. The development database was not changed |
| A2 Invented analysis | Removed; see below |
| A3 Shared lists | Every edit of a shared list must send `expectedVersion`. An outdated edit gets 409 `STALE_VERSION`. Approvals still end in the same transaction |
| A4 INBUCO changes | A changed barcode, SKU or brand ends the approval and returns the product to Pending review with an explanation. Price and stock do not |
| A5 Concerns | Merged concerns count once. Pigmentation never becomes melasma |

**Limit of A4:** INBUCO sends no ingredient, formula or manufacturer data. A new formula under the same barcode cannot be detected. An administrator uses "Request revision" on the product, which also works on an approved one.

### Evidence that invented results are gone

- `skin-analysis.mock-analyzer.ts` and the `AI_PROVIDER` setting were deleted. No hash is used in the skin modules or in recommendations.
- The assessment is a pure function of the stored answers. Customer, image address, time and request are not inputs.
- `confidenceScore` is always null and `metrics` always empty, also for older analyses. Their stored scores were kept but are never read.
- A real MySQL test gives two customers identical answers and different images, and gets an identical assessment.

## What was built

### Backend

| Module | New or changed |
|---|---|
| `skin-questionnaire/` | Questions, draft, publishing, versions, validation of what may be changed |
| `skin-profile/` | Saving answers with version check, owned products, privacy choice, deletion, and `SkinProfileContextService` for Phases 03 and 04 |
| `skin-analysis/` | `skin-assessment.ts` replaces the mock analyzer |
| `recommendations/` | Respects the privacy choice and leaves out declared allergens |
| `admin/users/` | Skin answers on a separate, audited endpoint |
| `erp/`, `product-intelligence/` | A3 and A4 |

It reuses the existing permissions, audit log, error format, transactions and customer-row locking. No dependency, job, provider or infrastructure was added.

### Dashboard and storefront

- **Dashboard:** a Questionnaire tab under Skin Intelligence, and "Show answers" on the customer page.
- **Storefront:** a new questionnaire, profile, owned products, privacy and analysis pages in Arabic and English. AI, photo, "match" and unproven claims were removed.

Details are in the [dashboard and storefront guide](PHASE_02_ADMIN_AND_STOREFRONT_GUIDE.md).

## Privacy and security

- Suggestions are off for customers of the new questionnaire until they allow them.
- "Delete my skin data" removes answers, analyses, owned products and allergies in one transaction. Account deletion also removes the privacy choices.
- Customers can reach only their own data. Another customer's analysis is reported as not found.
- The general customer list no longer contains skin answers. Opening them needs `SKIN_PROFILES_VIEW` and is recorded before the data is returned.
- Answers, allergies and images are sent to no outside service.

## Compatibility

**Not fully backward compatible.** Older requests still work, but fields that always had a value can now be null: `skinType`, `ageRange`, `productPreference` and `confidenceScore`. `metrics` is always empty. The mobile source is not in this repository, so the app was not tested. The exact changes it needs are in the [API contracts](PHASE_02_API_CONTRACTS.md#8-older-clients).

## Decisions made during the work

| Topic | What was done | Why |
|---|---|---|
| Older customers' suggestions | Stay on until declined | Avoids switching off something they use |
| `DELETE /skin-profile` | Keeps its old meaning; full deletion is a new endpoint | Older clients rely on it |
| `skinProfile` in the admin customer API | Always null | Skin answers must not be visible without the new permission |
| Main home banner | Shown without a photo | Every cut-out photo shows face-scan markings |
| Older order and refund tests | Updated to the behaviour of commit `4188409` | They no longer matched it; see the [test report](PHASE_02_TEST_REPORT.md) |

## Release conditions

| Condition | Who decides |
|---|---|
| Approve the data-use notice and its wording; now a draft, `draft-2026-12` | Owner with legal advice |
| Approve the rule for under 18 and unknown age: general care, no guardian's consent | Owner with legal advice |
| Update and test the mobile app | Mobile team |
| Enter and approve product safety data. Until then, leaving out allergens works only for products whose ingredients are recorded | Store administrators |
| Review the Arabic text | Native speaker |
| Check the banners published from the dashboard | Content owner |
| Rehearse the migration on a recent copy of production | Technical team |

Also open, but not blocking: how long to keep earlier answers, who receives the new permissions, and whether older customers must be asked again about suggestions.

## Remaining risks

- The previous backend must not run after customers save new answers; see [Going back](PHASE_02_DATABASE_AND_MIGRATIONS.md#going-back).
- The migration's duration on a large table is unknown.
- Four storefront browser tests outside this phase still fail; see the [test report](PHASE_02_TEST_REPORT.md#failures-that-remain).

## Not included

Routines, reminders, behaviour tracking, a new recommendation engine, photo analysis, outside AI, the mobile app and deployment. The next phase in the approved order is Phase 04. It has not been started.

Changed files are listed at the top of each source reference: [backend](PHASE_02_BACKEND_SOURCE_REFERENCE.txt), [frontend](PHASE_02_FRONTEND_SOURCE_REFERENCE.txt).
