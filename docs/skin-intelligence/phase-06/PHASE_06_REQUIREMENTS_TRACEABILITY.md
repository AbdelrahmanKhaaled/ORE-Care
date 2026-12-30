# Phase 06 — Requirements traceability

For the project owner and the technical team. State of 30 December 2026.

Every line was checked again in this phase, by a test on the final code or by reading the code. No line counts as done only because an earlier report says so.

| State | Meaning |
|---|---|
| **Verified** | Works on the final code; the evidence is named |
| **Corrected** | A defect was found in this phase, corrected and tested |
| **Blocked** | Needs something that is not available here |
| **Deferred** | Left out on purpose, or waiting for a decision |

At the start, some lines were "to be verified" or "to be corrected". None is left.

| | Verified | Corrected | Blocked | Deferred |
|---|---|---|---|---|
| Lines | 55 | 7 | 5 | 4 |

Tests are named by file: `…qa.ts` in `backend/tests/mysql/`, `NN` = `qa/e2e/NN-….spec.ts`, "store" = `customer/e2e/`.

## Phase 00: audit

| Requirement | State | Evidence |
|---|---|---|
| Made-up analysis results found and named as the main problem | Verified | The generator is gone from the code; `skin-profile.qa.ts` "old made-up scores are never shown" |
| INBUCO owns prices, stock and identity; the project owns product knowledge | Verified | `product-intelligence.qa.ts`, `skin-routine.qa.ts` "changes from INBUCO" |
| Work in small, additive database steps | Verified | [Database](PHASE_06_DATABASE_AND_MIGRATIONS.md) |
| Proposed name "AI skin routine" | Deferred | Not used: fixed rules, no AI. Final names are an owner decision |

## Phase 01: product intelligence

| Requirement | State | Evidence |
|---|---|---|
| Enter ingredients, use, suitability and restrictions in both languages | Verified | 15 w1, `product-intelligence.qa.ts` |
| Review and approval with a permission of its own | Verified | 15 w2, w6 |
| Approval ends when safety information changes | Verified | 15 w5, `product-intelligence.qa.ts` |
| INBUCO never overwrites this information, and the other way round | Verified | `skin-routine.qa.ts` "changes from INBUCO" |
| Templates, copying, bulk editing with preview | Verified | Dashboard tests, `product-intelligence.qa.ts` |
| Rules for using ingredients together | Verified | 15 w1, `skin-routine.qa.ts` |
| Similar concerns merged without losing answers | Verified | Upgrade with data |
| Real product information | Blocked | Client and qualified reviewer |

## Phase 02: questionnaire and profile

| Requirement | State | Evidence |
|---|---|---|
| Questionnaire in versions, both languages, managed in the dashboard | Verified | `skin-profile.qa.ts`, 11 |
| "Not sure" and "not answered" stay different; allergies are never lost | Verified | `skin-profile.qa.ts`, `mobile-contract.qa.ts` |
| Assessment from answers only, no score or diagnosis | Verified | Strict schemas in `mobile-contract.qa.ts` |
| Permission, withdrawal, deletion | Verified | `skin-profile.qa.ts`, `recommendations.qa.ts` |
| Owned products | Verified | `skin-profile.qa.ts` |
| Answers visible only with a permission, and recorded | Verified | `skin-profile.qa.ts`, 11 |
| Older app keeps its requests | Verified | `skin-profile.qa.ts`; [null values](PHASE_06_MOBILE_INTEGRATION_GUIDE.md#2-what-can-break-the-app-that-is-installed-today) need an app update |
| Claims without proof removed from the store | Verified | Store tests. Banners from the dashboard are not covered |
| Approved privacy notice | Blocked | Legal advice |

## Phase 03: skin routine

| Requirement | State | Evidence |
|---|---|---|
| Morning and evening routine by fixed rules, from approved products only | Verified | `skin-routine.qa.ts` "generation" |
| Unknown counts as unsuitable; incompatible products never together | Verified | The same, and unit tests of the rules |
| Budget, frequency, owned products, reasons for each step | Verified | The same |
| Alternatives, swapping, history, using again | Verified | "alternatives and swaps", "lifecycle" |
| Many requests at once | **Corrected** | First routines blocked each other; "many customers make their first routine at once" |
| Reminders with time zone, one a day | **Corrected** | Stopped for good after several failures; "keeps reminding a customer for months" |
| Cart: all, required only, buy again | Verified | `skin-routine.qa.ts`, store |
| Off by default, on the server | Verified | `mobile-contract.qa.ts`, four combinations |
| Structure of routines in versions | Verified | 13, `skin-routine.qa.ts` |

## Phase 04: recommendations

| Requirement | State | Evidence |
|---|---|---|
| Ten sections on home, product page and account | Verified | `recommendations.qa.ts`, store |
| Weights 35, 25, 20, 10, 10; own priority cannot override safety | Verified | Unit tests of the ranking, `recommendations.qa.ts` |
| Purchases, cart, wishlist, ratings from the server only | Verified | `recommendations.qa.ts` "refuses what only the server may say" |
| Sections without enough data hidden; general ones never called personal | Verified | `recommendations.qa.ts`, 14 |
| "Not interested", clearing the history | Verified | `recommendations.qa.ts`, store |
| Older list follows the same safety rules | **Corrected** | Age was not checked; "chooses nothing for a customer under 18 or of unknown age, in any list" |
| Sales counter follows completed orders | Verified | `recommendations.qa.ts` |
| Usefulness for customers | Deferred | Can be judged only after the release |

## Phase 05: dashboard and analytics

| Requirement | State | Evidence |
|---|---|---|
| Eleven pages with their permissions | Verified | 15 w6, also by direct request |
| The complete work of an administrator | Verified | 15 w1 to w5 |
| Small screens | **Corrected** | One page was 31 pixels too wide; 15 w7 |
| Arabic | Verified | Ten pages. "Change history" is English only: **deferred** |
| Exact figures, no invented past, small groups hidden | Verified | `skin-intelligence.qa.ts` |
| Safe files for Excel | Verified | 15 w4, `skin-intelligence.qa.ts` |
| Calculation in the background, once, recovers by itself | **Corrected** | Failures were counted for ever; `job-queue.test.ts` |
| Failures visible | Verified | `skin-intelligence.qa.ts` "health and jobs" |
| Message to staff when a task fails | Deferred | No such channel exists; [watching](PHASE_06_DEPLOYMENT_AND_ROLLBACK_GUIDE.md#watching-the-system) |
| Session stays when a page is left | Verified | Session tests in both applications, store |
| Started and abandoned questionnaires | Deferred | Would be new tracking; owner decision |

## Phase 06

| Section of the brief | State | Evidence |
|---|---|---|
| A Baseline and this matrix | Verified | [Implementation report](PHASE_06_IMPLEMENTATION_REPORT.md#starting-point) |
| B1 Session renewal | Verified | `auth-otp.qa.ts`, session tests. Safe configuration written down |
| B2 Older recommendations and privacy | **Corrected** | See Phase 04 |
| B3 Background tasks | **Corrected** | See Phases 03 and 05 |
| B4 Secrets, temporary files, container | Verified | [Security report](PHASE_06_SECURITY_AND_PRIVACY_REPORT.md#secrets) |
| B5 Remaining technical limitations | Verified | Accepted and explained; two lint warnings removed |
| C Skin routine from end to end | Verified | [QA report](PHASE_06_FINAL_QA_REPORT.md#skin-routine) |
| D Recommendations from end to end | Verified | [QA report](PHASE_06_FINAL_QA_REPORT.md#recommendations) |
| E Dashboard | Verified | 15 |
| F Shop and INBUCO | Verified | `real-mysql.qa.ts`, `order-lifecycle.qa.ts`, 01 to 06 |
| G Mobile documents, models, Postman | Verified | `mobile-contract.qa.ts`, Dart check, 78 requests |
| G Flutter app | Blocked | No source here. No other app on this computer was touched |
| H Migrations with invented data | Verified | [Database](PHASE_06_DATABASE_AND_MIGRATIONS.md) |
| H Rehearsal with a copy of production | Blocked | No authorised copy |
| I Measurements at 1, 10 and 25 | Verified | [Performance](PHASE_06_PERFORMANCE_REPORT.md) |
| I Measurements on the server | Blocked | Owner |
| J Four combinations of the switches | Verified | `mobile-contract.qa.ts`, store with both off |
| K Decisions | Verified | [Decisions and gates](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md); the decisions themselves are open |
| L Final test run | Verified | [QA report](PHASE_06_FINAL_QA_REPORT.md#results) |
| M List for GitHub | Verified | [Allowlist](PHASE_06_GIT_STAGING_ALLOWLIST.txt). Nothing was staged |
| N Package for the test server | Verified | [Deployment guide](PHASE_06_DEPLOYMENT_AND_ROLLBACK_GUIDE.md), prepared only |
| O Sixteen documents and two Postman files | Verified | Links and contents checked |
