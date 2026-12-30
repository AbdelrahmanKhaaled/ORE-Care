# Phase 06 — Business decisions and release gates

For the project owner. State of 30 December 2026.

**Nothing here has been approved.** The column "Now" shows the cautious value the software uses until you decide. Successful tests are not medical approval, and the privacy text is a draft.

| Blocks | Meaning |
|---|---|
| **Deployment** | Decide before the new version goes to production, even with both features off |
| **Release** | Decide before customers get routine or personal suggestions |
| No | Works as it is, can be changed later |

## 1. Decide first

1. **When does the updated mobile app come out?** Without it, the new version can make today's app crash.
2. **Privacy text and age rule,** with legal advice.
3. **Who checks and approves products?** Without approved products, routines and personal suggestions stay empty.

## 2. Legal decisions

| Decision | Now | Recommendation | Effect | Blocks |
|---|---|---|---|---|
| **Privacy notice** | Draft `draft-2026-12-b`. The questionnaire is available to customers as soon as the version is deployed | Have it approved in both languages. Then publish it with a new version number; customers are asked again | Until then, answers about skin and allergies are collected under a draft | **Deployment** to production, **release** |
| **Age and guardian** | Under 18 or unknown: no personal suggestions, no activity. Under 18 with permission: a routine of products confirmed for gentle care. No guardian is asked | Legal advice. If in doubt, no routine under 18; this needs a small change | Who may use the routine | **Release** |
| **Customers of the older form** | Adults who were never asked keep the older list until they refuse. Nothing is recorded | Ask them once when they next open the app. Until legal advice says otherwise, consider an empty list | Affects the older list in the app | Your confirmation before **deployment** |
| **How long activity is kept** | Used for 180 days | Choose a period, at most 180 days | Shorter means weaker suggestions | **Release** of suggestions |
| **Automatic deletion** | **Off.** Older activity stays stored, but is not used | Switch it on as soon as the period is approved | Cannot be undone for deleted rows | **Release** of suggestions |

## 3. Product data and responsibility

| Decision | Now | Recommendation | Effect | Blocks |
|---|---|---|---|---|
| **Who checks products** | Nobody named. No real product was approved | Name a qualified person, and a second one who approves. The client is responsible for correct information | The software cannot notice a wrong ingredient list | **Release** |
| **Which products first** | – | Cleanser, moisturiser and sunscreen for every skin type, in stock, with rules for using them together | Without them customers see "no checked product fits yet" | **Release** |
| **Checking again** | Only when something changes in INBUCO or the dashboard | Once a year, and whenever a supplier announces a new formula | INBUCO does not report new formulas | No |

## 4. Permissions

| Permission | Now | Recommendation | Blocks |
|---|---|---|---|
| `PRODUCT_INTELLIGENCE_APPROVE`: approve products | Super administrators only | The qualified reviewer, not the person who enters the data | **Release** |
| `ROUTINE_TEMPLATE_PUBLISH`: publish the structure of routines | Super administrators, and whoever may approve products | One or two people | No |
| `SKIN_QUESTIONNAIRE_MANAGE`: change questions | Super administrators only | One person, with legal advice for the notice | No |
| `SKIN_PROFILES_VIEW`: see customers' answers | Super administrators only | Nobody else, unless support needs it. Every opening is recorded | No |
| `SKIN_OPERATIONS_MANAGE`: repeat tasks | Super administrators, and whoever may change settings (`SETTINGS_UPDATE`) | Technical team | No |

## 5. Names and texts

| Decision | Now | Recommendation | Blocks |
|---|---|---|---|
| **Names of the features** | "My Skin Routine", "Suggestions for you" | Keep them. Do not use "AI" or "analysis": the features follow fixed rules | **Release** |
| **Arabic texts** | Written, not checked by a native speaker | Have store, notice, notifications and dashboard checked | **Release** |
| **Banners and messages** from the dashboard | Not examined | Remove claims about AI, face scans, safety or treatment | **Deployment** to production |

## 6. Values of the software

Chosen without real customers. None blocks anything; look at the analytics after some weeks.

| Decision | Now | Recommendation | Effect | Where |
|---|---|---|---|---|
| **Ranking**: skin profile, similarity, activity, popularity, own priority | 35, 25, 20, 10, 10 | Keep for the first three months | Order of suggestions, never whether a product is suitable | Recommendations |
| **"Not interested"** | 180 days | Keep | How long the product stays hidden | Recommendations |
| **"Frequently bought together"** | At least 5 orders by 3 customers, and 1.2 times more often than by chance | Keep; lower it only if the section stays empty | Fewer orders make chance results more likely | Recommendations |
| **New routines and swaps per day** | 30 for each customer | Keep | Protects the server | Routines |
| **Latest time for a reminder** | 60 minutes after the planned time | Keep | After that it is not sent | Routines |
| **Counting of started and abandoned questionnaires** | No | Keep. It would be additional tracking | – | – |
| **Alarm when a task fails** | Shown in System health only | Decide who looks at it daily | Failures can go unnoticed | – |

## 7. What changes even with both features off

Please agree to these before the deployment. They reach every customer:

1. The questionnaire, skin profile and privacy choices are available, with the draft notice.
2. The skin analysis shows no scores any more, only a summary of the customer's answers.
3. The older suggestions in the app become empty for most customers, because no product is approved yet.
4. General sections such as "Popular products" and "Similar products" appear on the home and product pages. Each can be switched off in the dashboard.
5. "Best sellers" follows real sales, so its order changes.
6. Claims that could not be proven, such as "dermatologist tested" and "50,000+ customers", are gone from the store.
7. Two pairs of similar skin concerns are shown as one.

## 8. Release gates

| Gate | Test server | Production | Release a feature | State |
|---|---|---|---|---|
| Tests, builds and migration check with invented data | Needed | Needed | Needed | **Done** |
| Your approval of the staging list; commit and push | Needed | Needed | Needed | Open |
| Backup restored successfully on the server's version | Needed | Needed | Needed | Open |
| Rehearsal on a copy of the database concerned | Needed | Needed | Needed | **Blocked:** no copy |
| Updated mobile app published and in use | Tell its testers ¹ | Needed | Needed | **Blocked:** source not available |
| Section 7 agreed, privacy text clarified | – | Needed | Needed | Open |
| Sections 2, 3 and 5 decided | – | – | Needed | Open |
| Routine and suggestions in the app tested on devices | – | – | Needed | Blocked |
| Speed measured on the server | – | Needed | Needed | Open |
| Your written approval for exactly this step | Needed | Needed | Needed, one for each feature | Open |

¹ The app that uses the test server can crash as soon as the new version is there.

## 9. Verdicts

| | Verdict | Reason |
|---|---|---|
| Phase 06 implementation | **GO** | All tests that are possible here pass |
| Backend and dashboard as a release candidate | **GO** | Final code tested and built |
| Mobile handoff documents | **GO** | Complete, and checked against the real API |
| Mobile app itself | **BLOCKED** | Its source is not here |
| Ready for GitHub | **GO**, waiting for your approval | The list is exact; nothing was staged |
| Ready for the isolated test server | **Conditional GO** | After backup, restore and rehearsal on the server's own copy, and your approval |
| Ready for production | **NO-GO** | Mobile app, rehearsal, legal text |
| Release of the skin routine | **NO-GO** | The same, approved products, age rule |
| Release of personal suggestions | **NO-GO** | The same, approved products, period for keeping activity |
