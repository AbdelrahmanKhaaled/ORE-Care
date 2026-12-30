# Phase 05 — Release readiness checklist

For the project owner and the people who release. State of 30 December 2026.

**Release to customers: NO-GO.** Both features are switched off by default. Only the server settings `SKIN_ROUTINE_ENABLED=true` and `PERSONALIZED_RECOMMENDATIONS_ENABLED=true` turn them on; the dashboard cannot.

A tick in this list is a note, not proof. Attach the decision or document.

## 1. Before the backend is deployed

These apply even when both features stay off.

| | Condition | Who | Proof |
|---|---|---|---|
| ☐ | **Mobile app** accepts empty values for skin type, age range, preference and confidence score, and an empty list of metrics. **An older app can crash.** | Mobile team | Test of the released app version against this backend |
| ☐ | Mobile app reads the notice version from the API and handles an empty recommendation list | Mobile team | The same test |
| ☐ | Backend, dashboard and storefront changes are reviewed and committed. Nothing is committed yet | Technical team | Review |
| ☐ | All 28 migrations rehearsed on a recent **copy of production**, with times and checksums | Technical team | Report, using [the guide](../../release/production-migration-rehearsal.md) |
| ☐ | Backup, order of deployment and way back are written down and agreed | Technical team | Plan, based on [database and migrations](PHASE_05_DATABASE_AND_MIGRATIONS.md#applying-it) |
| ☐ | One background worker is running and its memory limit fits | Technical team | System health after deployment |
| ☐ | "Best sellers" may change its order, and general sections appear on the home and product pages | Owner | Agreement |

## 2. Legal decisions

| | Decision | What the software does until then |
|---|---|---|
| ☐ | **Privacy notice** `draft-2026-12-b`, in both languages | It is a draft. The features stay off |
| ☐ | **Age and guardian:** from which age, and whether a guardian must agree | Under 18 or unknown: only general care products. Activity is never recorded or used |
| ☐ | **Customers of the older form,** who were never asked with the new notice | Their earlier list of recommendations stays. Nothing they do is recorded until they agree to the current notice |
| ☐ | **How long activity is kept** | Used for 180 days; **not deleted automatically**. After approval, turn on "Also delete older activity" |

## 3. Product data

| | Condition | Where to see it |
|---|---|---|
| ☐ | A qualified person entered and approved real product information | Catalogue readiness, Approval center |
| ☐ | Rules between ingredients are approved | Product intelligence → rules; "Without a compatibility rule" on the overview |
| ☐ | Each routine structure has an approved product in stock for every required step and skin type | Catalogue readiness → reach |
| ☐ | No approval is outdated | Approval center → Approval outdated |

No real product was filled in or approved during this work. Without this data, routines and personal suggestions stay mostly empty.

## 4. Texts

| | Condition | Who |
|---|---|---|
| ☐ | Arabic reviewed by a native speaker: storefront, notice, dashboard, notifications | Reviewer |
| ☐ | Banners and messages managed in the dashboard make no claim about AI, safety or treatment | Content owner |
| ☐ | Names "My Skin Routine" and "Suggestions for you" | Owner |

## 5. Provisional values

They work, but were chosen without real customers. Owner to confirm or change.

| Value | Now | Changed in |
|---|---|---|
| Ranking shares: profile, similarity, activity, popularity, own priority | 35, 25, 20, 10, 10 | Recommendations |
| "Not interested" | 180 days | Recommendations |
| Bought together | 5 orders, 3 customers | Recommendations |
| New routines and replaced products per customer and day | 30 | Routines |
| Reminder at most this late | 60 minutes | Routines |
| Click to cart, click to order | 24 hours, 7 days | Fixed |
| Smallest group shown in analytics | 10 customers | Fixed |

## 6. Operation

| Risk | What to do |
|---|---|
| Many very active customers at once make the home sections slower, see [measurements](PHASE_05_TEST_AND_PERFORMANCE_REPORT.md#performance) | Measure on the real server before releasing personal recommendations. More processes, or fewer compared products (setting) |
| The limits for sign-in renewal and for events are kept per process | Consider this when running several servers |
| No alarm is sent when the calculation fails | Look at System health, or have the technical team watch it |
| Files with product data leave the system | Give the permissions only to those who need them; every file is in the change history |

## 7. Order of release

1. Sections 1 to 4 are complete.
2. Deploy with both features off. Check System health and the shop.
3. Release **one** feature, with the owner's written approval.
4. Watch System health and the analytics. To stop, set the switch to `false` and restart the server.
5. Release the other feature.

## 8. Needed for Phase 06

Phase 06 (final QA and mobile handoff) has **not** been started and waits for explicit approval. It needs:

- access to the mobile app's source, or its team;
- a recent copy of production, or a person who runs the rehearsal;
- the decisions of section 2;
- some approved real products for the final test.
