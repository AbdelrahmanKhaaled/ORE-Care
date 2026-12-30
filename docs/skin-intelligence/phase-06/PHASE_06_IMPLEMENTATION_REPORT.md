# Phase 06 — Implementation report

For the project owner's technical team. State of 30 December 2026: branch `main`, based on commit `4188409`, nothing committed.

**Implementation: GO.** Production and release to customers: **NO-GO** until the [release gates](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md) are met.

This phase checked and corrected what Phases 01 to 05 built. It added no feature, dependency, migration or service.

## Starting point

Checked in the working tree, not taken from reports:

| | Expected | Found |
|---|---|---|
| Branch and commit | `main`, `4188409` | The same |
| Changed entries in Git | 304, nothing staged | The same |
| Migrations | 28 | 28, of which 5 are not in the commit |
| Tests of Phase 05 | 2,366 backend, 330 dashboard, 693 storefront | The same before the first change |
| Features | Off by default | Off, in code and in `.env.example` |

## Defects found and corrected

| # | Defect | Effect | Correction |
|---|---|---|---|
| 1 | The older `GET /recommendations`, and the profile part of the new sections, did not check the age | A customer under 18 or of unknown age who had agreed got a list chosen from their skin answers | Only adults get anything personal, in every endpoint. Others get general lists, still without products containing a declared allergen |
| 2 | Tasks that repeat for ever, such as reminders and the calculation of totals, counted every failure of their whole life | After a few failures spread over months the task stopped for good | A successful run sets the count back to zero |
| 3 | A task that was planned again while another server was about to take it could run too early or twice | Rare; needs several processes | Taking a task also checks its planned time |
| 4 | Customers making their **first** routine at the same moment blocked each other in the database | Up to 6.7 s, and 2 of 50 requests refused with "please try again" at 25 at once | The active routine is read first and changed by its id. Median 3.1 → 2.5 s, none refused |
| 5 | Recommendation analytics was 31 pixels too wide on phones | The page moved sideways | The filters fit the width |
| 6 | Two unneeded variables in tests | Two lint warnings | Removed. All three applications have no warning now |

Defects 1 to 3 already existed in Phases 01 to 05; 4 was found by the measurements, 5 by the new browser test. For defects 1, 2, 3 and 4, a check with the correction taken back showed that the new tests really fail without it.

### Files changed for this

| Defect | Files |
|---|---|
| 1 | `backend/src/modules/skin-profile/activity-permission.ts`; `recommendations/recommendations.service.ts`, `sections.service.ts`, `recommendations.admin.ts`; texts in `frontend/src/features/skin-intelligence/copy.ts` and `customer/src/features/recommendations/` |
| 2, 3 | `backend/src/modules/jobs/job-queue.ts`; `recommendations/refresh.service.ts`; `skin-routine/routine-reminders.ts` |
| 4 | `backend/src/modules/skin-routine/routine.repository.ts` |
| 5 | `frontend/src/features/skin-intelligence/components/analytics-views.tsx` |
| 6 | `services/api.test.ts` in `frontend/` and `customer/` |

The complete code is in the [backend](PHASE_06_BACKEND_SOURCE_REFERENCE.txt) and [frontend](PHASE_06_FRONTEND_SOURCE_REFERENCE.txt) source references.

## Tests added

| Where | New | Covers |
|---|---|---|
| `backend/tests/mysql/mobile-contract.qa.ts` with `tests/helpers/mobile-contract.ts` | 20 | Every answer the app gets, as strict schemas, and all four combinations of the switches |
| `backend/tests/mysql/auth-otp.qa.ts` | 4 | Session renewal by several servers at once |
| `backend/tests/mysql/skin-routine.qa.ts` | 6 | INBUCO changes, first routines at once, reminders over months |
| `backend/tests/mysql/recommendations.qa.ts` | 1 | No personal choice under 18 or for unknown age |
| Backend, dashboard, storefront units | 2, 3, 3 | Job queue; renewal while leaving a page, in several tabs, while signing out |
| `qa/e2e/15-administrator-workflow.spec.ts` | 7 | The complete work of an administrator, permissions, languages, small screens |
| `docs/postman/ore-care-skin-intelligence…` | 74 requests | The mobile contract by hand |

## Review of the open risks of Phase 05

### B1 Session renewal

| Case | Result |
|---|---|
| Several requests, tabs or a page left during renewal | One renewal; all get the result. Tested in both web applications and in the browser |
| Signing out during renewal | Signing out wins on the same server. On another server at most the new session remains, never the old token |
| Expired, reused or stolen token | Refused. A reused token ends all sessions, as before |
| Renewal answer lost between API and web server | The customer signs in again |
| Several web server processes | **Limitation.** Each process remembers a renewal for 10 seconds on its own |

**Safe configuration:** one process for each of the two web applications, or sticky sessions in the load balancer. Several API processes are no problem for sessions.

### B3 Background tasks

- Verified on MySQL: two workers, an expired lock, a server that stops during a run, a late result of the old run, a run that fails halfway, a repeated run, and starting again after a restart. The results are the same and nothing is stored twice.
- Waiting tasks of one kind do not hold up others: due tasks are taken by planned time.
- Reminders follow the customer's time zone, also when the clocks change.
- With the features off no reminder is sent and no activity is recorded. The sales totals are still calculated, because "Best sellers" and general sections use them.
- **Alarm:** the project has no channel for messages to staff. Notifications exist only for customers. Building one would be a new feature, so failures are shown in Skin Intelligence → System health and written to the server log. How to watch both: [deployment guide](PHASE_06_DEPLOYMENT_AND_ROLLBACK_GUIDE.md#watching-the-system).

### B5 Accepted limitations

None of these blocks a release on one server.

| Limitation | Exact effect | Safe use |
|---|---|---|
| Request limits are counted per API process | With *n* processes a customer can send *n* times as much | One API process |
| Counters for the dashboard are written every 10 seconds | A process that is killed loses at most 10 seconds of counts. Orders, routines and answers are never affected; a normal restart loses nothing | Restart with `pm2 restart`, not `kill -9` |
| Personal home sections for many very active customers | About 9 a second from one process | Measure on the server before releasing the feature |
| Older `GET /recommendations` | 0.3 s with 12,000 approved products on MySQL 8.0.46; 1.9 s on 8.0.30 | Use 8.0.46 or later |
| An order whose saving takes longer than 5 seconds is refused and undone completely | Seen only while the test computer was frozen; see [QA report](PHASE_06_FINAL_QA_REPORT.md#failures-during-the-work) | Not changed. It is outside this work, and there is no sign of a defect |
| INBUCO does not say when a formula changes | A new formula under the same barcode is not noticed. A changed number, barcode or brand ends the approval. A barcode that is removed and replaced later by another is not noticed either | Reviewers check products again at regular intervals |

## Corrections to earlier documents

The earlier documents were left as they are. These statements in them are no longer right, or were incomplete:

| Document | Statement | Correct |
|---|---|---|
| Phase 03 API contracts, §3 | `GET /routines` returns five fields for each routine | Also `archivedAt`, `complexity`, `estimatedCost`, `currency` |
| Phase 03 API contracts, §7 | An outdated routine is answered with `ROUTINE_OUTDATED` | Only when swapping and activating. Its products can still be added to the cart; each is checked again |
| Phase 05 implementation report and release checklist | Customers of the older form keep their earlier list | Only adults |
| Phase 05 implementation report, "Remaining risks" | No limit given for failures of repeating tasks | See defect 2 |
| Phase 05 dashboard guide and summary | All eleven pages are in Arabic and English | **Ten.** "Change history" uses the shared audit list, which is in English only. Translating it concerns the whole dashboard and was not part of this work |
| Phase 05 implementation report | The older `GET /recommendations` takes 1.9 s | On MySQL 8.0.30. On 8.0.46, the version reported for the test server, 0.3 s |

`docs/api/recommendations.md` and `docs/api/mobile-backend-integration-checklist.md` describe the current state and were updated.

## Decisions made during the work

| Decision | Why |
|---|---|
| Customers under 18 keep a routine of products confirmed for general care | It uses no activity and follows the cautious rule of Phase 02. **Owner to confirm**, see [decisions](PHASE_06_BUSINESS_DECISIONS_AND_RELEASE_GATES.md#2-legal-decisions) |
| Adults of the older form, who were never asked, keep the older list until they decline | The rule of Phase 05 was not changed. Nothing they do is recorded. **Owner to confirm** |
| No message to staff when a task fails | See B3 |
| No Redis, no shared counters | New infrastructure needs approval |

## Rules that were kept

One agent did all the work. Nothing was committed, pushed or deployed. The owner's development database, port 3317, remote servers and real providers were never used. No product was approved. Both features stay off.
