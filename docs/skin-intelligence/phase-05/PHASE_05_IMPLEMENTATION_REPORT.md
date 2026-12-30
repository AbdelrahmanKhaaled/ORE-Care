# Phase 05 — Implementation report

For the project owner's technical team. State of 30 December 2026: branch `main`, based on commit `4188409`, nothing committed.

**Implementation: GO. Release to customers: NO-GO** until the [release checklist](PHASE_05_RELEASE_READINESS_CHECKLIST.md) is complete.

The original brief and the prompt to resume were both complete: each ended with its agreed marker.

## Interruption and recovery

| | |
|---|---|
| What happened | On 29 December at about 21:01 every new command failed, in both shells, even the simplest one. The computer was restarted on 30 December at 10:56 |
| Cause | Not proven. The computer was almost out of memory at the time, and nothing else unusual was found |
| Where work stopped | Just after the browser tests of the new dashboard were written. The next step, checking and building the dashboard, had failed to start |
| Shell recovery | Bash, PowerShell, Git, Node and npm work again without any change. Nothing was reinstalled |
| Project files | Complete. No file was lost, reset or recreated |
| Test databases | Lost with the restart. They held made-up data only |
| New test database | A separate MySQL 8.0.30 process with its own empty data folder on `127.0.0.1:3319`. It was checked to be empty and ours before use. The owner's own MySQL and port 3317 were never touched |
| Faster test runs | The tests ran in an exact copy of the working tree on the computer's faster disk. A clean-up of temporary files removed part of that copy once; it was made again. The project was not affected |
| Rebuilt without need | Nothing |

### Checkpoint when work resumed

| Requirement | State then | Afterwards |
|---|---|---|
| A2 session renewal | Implemented, tested before; final run open | Verified again |
| A3 age and permission | Implemented, database tests passed | Verified again |
| A4 performance | Implemented; "before" measured, "after" only in part | Both measured again on the same database |
| A5 to A7 tasks, switches, defaults | Implemented and tested | Verified again |
| B to G, I to M dashboard, analytics, settings, preview, health, permissions, files | Implemented; browser tests written and never run | Verified |
| H, P migration | Implemented and rehearsed in part | Rehearsed again completely |
| N Arabic and English, small screens | Implemented; not seen in a browser | Verified |
| Q final test runs, builds | Not done | Done |
| R measurements | Partly done | Done |
| O, U documents | Not started | Written |
| Blocked | Nothing | Nothing |

**Before the interruption:** all application code of this phase, its unit and database tests, and the browser tests as files.
**After resuming:** migration rehearsal, all final runs, measurements, documents, and the corrections in the [test report](PHASE_05_TEST_AND_PERFORMANCE_REPORT.md#failures-during-the-work).

## Phase 04 closure

| Item | Found | Done |
|---|---|---|
| A1 Database | Earlier container gone | Own database on port 3319, 27 earlier migrations rehearsed before a new one was written |
| A2 Session renewal | A renewal token works once. A page that was left during the renewal sent the same token again, and the API ended all sessions | See [below](#session-renewal) |
| A3 Age | Activity of customers under 18 could be recorded | Activity is recorded, used and linked only for adults who agreed to the current notice |
| A3 Older customers | Their earlier permission was accepted for the profile | Their list from before stays. Everything new needs a new agreement: `PUT /skin-profile/privacy` or the privacy page |
| A4 Performance | Weak with many active customers; the calculation needed much memory | See [measurements](PHASE_05_TEST_AND_PERFORMANCE_REPORT.md#performance) |
| A5 Background tasks | A run that lasted longer than its lock could be started twice | The lock is renewed, and results are stored only by the run that still owns the task. Failures, duration and age are recorded |
| A5 Limit for events | Counted per process | Kept. A shared limit needs new infrastructure or a database write per request. With *n* servers up to *n* × 60 requests a minute are possible; repeated events are stored once anyway |
| A6 Switches | Off by default, checked on the server | Unchanged. The dashboard shows them and cannot change them |
| A7 Defaults | Assumed in Phases 03 and 04 | Kept as provisional. Daily limit and reminder delay are now settings; publishing a structure has its own permission |

### Session renewal

- **Cause:** the browser stops the request when the page is left, so the new cookie never arrives. The next page sends the used token, which the API treats as stolen.
- **Fix, storefront and dashboard:** the web server hands the result of one renewal to every request of the same browser with the same cookie, for 10 seconds. The browser finishes the renewal even when the page is left. A sign-out always wins over a renewal that is on its way.
- **Unchanged:** the API, how long tokens live, and that a token used again later or from another browser ends all sessions.
- **Not covered:** the answer of the API being lost on its way to the web server, and several web servers without sticky sessions. In both cases the customer signs in again.

### Activity and age

| Customer | Recorded with the customer | Used for ranking | "Not interested" | Click followed to an order |
|---|---|---|---|---|
| Adult, agreed to the current notice | Yes | Yes | Yes | Yes |
| Under 18 or unknown age | No | No | Refused | No |
| Not asked, declined, or agreed to an older notice | No | No | Refused | No |
| Guest | No | No | – | No |

- The age comes from the account's date of birth, otherwise from the questionnaire. It is never guessed.
- When the age changes to under 18 or becomes unknown, the recorded activity is deleted in the same step.
- The check is in one place, `skin-profile/activity-permission.ts`, used by recording, ranking, feedback and the cart.
- For everybody else only "a section was seen" or "opened" is counted, without the customer.

## What was built

### Backend, in `backend/src/modules/`

| Part of the brief | Where |
|---|---|
| C Overview, S release list | `skin-intelligence/overview.service.ts` |
| E to G Analytics | `skin-intelligence/analytics.service.ts`, `periods.ts` |
| H Daily totals | `recommendations/refresh.service.ts`; `skin-intelligence/counters.ts` |
| K Health and tasks | `skin-intelligence/operations.service.ts`, `jobs/job-queue.ts` |
| M Files | `skin-intelligence/exports.service.ts`, `common/utils/csv.ts` |
| I Settings | `skin-routine/routine-settings.ts`, `settings/versioned-setting.ts` |
| D Filters and queues | `admin/products/products.repository.ts`, `product-intelligence/` |
| D Coverage, J preview | `skin-routine/routine.admin.ts`, `recommendations/recommendations.admin.ts` |
| L Permissions, audit | `permissions/permissions.catalog.ts`, `audit/` |

### Dashboard, in `frontend/src/features/`

Eleven pages under **Skin Intelligence**, in `skin-intelligence/`. Existing screens were moved into them, not rebuilt: the shared lists, questions, routine structure, recommendation settings, trial runs and the audit list. The earlier address of the recommendations page leads to the new one.

### Storefront

Session renewal, and the texts and buttons for customers whose activity may not be recorded.

**Reused:** job queue, settings table with version check, permissions, audit log, product list and its filters, bulk editing, chart library, design system. **No dependency, service or provider was added.**

## Speed

| Change | Why |
|---|---|
| "Bought together" is counted with numbers instead of long IDs, and orders are read in pages | Memory and time of the calculation |
| Usage is calculated one day at a time; unchanged rows are not written | The same |
| Finding routine products uses a new index and reads only IDs first | Routine generation |
| Everything about the compared products is read with one query instead of one per kind of data | Home and product sections with many customers at once |
| Clicks are always looked up by customer | Without this, MySQL sometimes needed 25 seconds more |
| A change of shared data withdraws approvals in groups of 500 products | A rule that concerned 12,000 products could not be approved at all |

Results are the same: the rows of the old and new calculation were compared and are identical.

## Defects found on the way and fixed

| Defect | Effect | Fix |
|---|---|---|
| Evening figures of the routine analytics were always 0 | Wrong name of the period in new code | Corrected and tested with saved steps |
| An invented queue name in the address could break the approval page | New code | Unknown names open the first queue |
| The dashboard said the totals are calculated hourly | It is every six hours | Text corrected |
| The release list said that seen sections are counted while the features are off | Only requests are counted then | Text corrected |
| The calculation sometimes took 39 instead of 9 seconds | MySQL chose a slow way to find clicks, depending on its statistics | The way is fixed in the query |
| Approving a rule for 12,000 products failed after 20 seconds (since Phase 01) | One statement with 12,000 values | Groups of 500 |
| The tab of the open page was hidden on narrow screens | New code | It scrolls into view |
| A customer who agreed, but whose age is unknown, got the answer "personal suggestions off" | The page did not say what to do next. Found by a browser test | The answer is `ON` with the reason `AGE_RESTRICTED`. Nothing is recorded, as before |

## Differences from the brief

| Brief | What was done | Why |
|---|---|---|
| Started questionnaires, completion rate, abandonment | Shown as not available | Never recorded. Recording them would add tracking |
| Bulk approval | Not offered; bulk editing stays | Each approval needs a look at the product |
| "Insufficient coverage" and "incompatible products" as ready-made customers | They appear as empty steps and reasons in every trial run | They are properties of the catalogue, not of a customer |
| Limits per customer shared by all servers | Per process | See A5 |
| Settings of windows for attribution | Fixed | Changing them would make periods incomparable |
| Editing questions on a new page | The existing editor, on the new page | Not to build it twice |

## Remaining risks

- **Many very active customers at once** still slow down the home sections. The page does not wait for them. Measure on the real server first.
- Counters can lose up to 10 seconds when a server is killed. Saved routines and orders are exact.
- Analytics of saved routines and questionnaires become smaller when customers delete their data.
- A return more than 30 days after the order no longer changes the totals.
- No alarm is sent when the calculation fails; System health shows it.
- Ranking weights were not tested with real customers.
- An order whose saving takes longer than 5 seconds is refused with an error and undone completely. This limit existed before and was seen once, when the test computer paused. It was not changed.
- The older `GET /recommendations` took about 1.9 seconds on MySQL 8.0.30 with 12,000 approved products. It was faster on 8.0.46. Check the version on the server and measure there.
- The MySQL version of the tests changed during the work (8.0.46, then 8.0.30). All final tests ran on 8.0.30.

## Not included

Phase 06, the mobile app, outside AI, photo analysis, diagnosis, real product data, automatic approval, deployment.

Every changed file is listed at the top of the source references: [backend](PHASE_05_BACKEND_SOURCE_REFERENCE.txt), [frontend](PHASE_05_FRONTEND_SOURCE_REFERENCE.txt).
