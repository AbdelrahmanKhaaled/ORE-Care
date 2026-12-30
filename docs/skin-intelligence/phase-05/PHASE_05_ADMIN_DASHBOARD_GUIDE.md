# Phase 05 — Dashboard guide

For store administrators.

Open **Skin Intelligence** in the menu. All pages are in Arabic and English; the button at the top switches. You see only the pages you have permission for.

## Pages and permissions

| Page | What for | Permission |
|---|---|---|
| Overview | State of the catalogue, use, release list | Any of the permissions below, except View Audit Logs. The catalogue numbers need View Products, the use needs View Analytics |
| Product intelligence | Ingredients, groups, rules and the other shared lists | View Products |
| Catalogue readiness | Which products can be used, and what is missing | View Products |
| Approval center | What waits for somebody | View Products |
| Questionnaire | The questions, and how often they are answered | View Products or Manage Skin Questionnaire for the questions, View Analytics for their use |
| Routines | Structure, limits, trial run | View Products; for the limits View or Update Settings |
| Routine analytics | Use of routines | View Analytics |
| Recommendations | Settings and trial run | View Settings |
| Recommendation analytics | Use of the sections | View Analytics |
| System health | Background work | View Settings, Update Settings or Run Skin Intelligence Jobs |
| Change history | Who changed what | View Audit Logs |

| To do this | You need |
|---|---|
| Edit product information | Update Products |
| Approve products and rules | Approve Product Intelligence |
| Publish a routine structure | **Publish Routine Template** (new), or Approve Product Intelligence as before |
| Change limits and recommendation settings | Update Settings |
| Update the totals now, run a failed task again | **Run Skin Intelligence Jobs** (new), or Update Settings as before |

A super administrator gives permissions under Users. Nobody received the two new ones automatically.

The earlier address of the recommendations page still works and leads to the new one.

## Overview

- **Catalogue now:** select a number to open exactly these products.
- **Use by customers:** the last 30 days.
- **Release status:** whether each feature is on for customers. It can only be seen here; the switches are on the server.
- **Before customers may use it:** three points are measured. The other ten need your decision or a document. **They always say "Open"**, because the system cannot know whether it was done. Use the [release checklist](PHASE_05_RELEASE_READINESS_CHECKLIST.md) to keep track.

## Catalogue readiness

Filter by category, brand, skin type, routine step, review state, missing information or the reason a product is left out. Filters can be combined, and the address of the page keeps them, so you can share it.

Each product shows what is missing and why it is left out. Open it to go straight to its Skin Intelligence tab.

**Reach of the approved products** shows for each step and skin type how many products are ready, which routine structures have an empty required step, and which combinations have no rule.

"Ready" means complete and approved. It is not a medical guarantee.

## Approval center

| Queue | Contains |
|---|---|
| Waiting for review | Submitted by somebody |
| Needs revision | Sent back, with the note |
| Approval outdated | Approved before, then something changed. Not used until approved again |
| Changed by the ERP | Name, brand or category changed there |
| Changed by a shared list | An ingredient, skin type or step was changed |
| Not started, Ingredients missing | Information to enter |
| Left out of routines, Left out of personal suggestions | Not approved for this use |

Approve on the product itself, where you see all its information. **Nothing is approved automatically or in bulk.** If a colleague changed the product meanwhile, you are told so and can load the latest state.

## Routines

- **Structure:** steps for morning and evening. Publishing applies to new routines; saved ones ask the customer to check them.
- **Limits:** new routines and replaced products per customer and day (5–200, now 30), and how late a reminder may be sent (15–180 minutes, now 60). Both are provisional. Safety checks are not settings.
- **Trial run**, see below.

## Trying things out

On the pages Routines and Recommendations choose a **ready-made customer**: not signed in, new, profile without activity, returning, declined, allergies not known, general care only, small budget. It fills in the form; you can change everything.

You see the result, why each product was chosen, what was left out and why, and whether the general list was shown instead. Unsaved settings can be tried.

Everything is made up. Nothing is saved, sent or counted, and no real customer can be chosen.

## Analytics

Choose 7, 30 or 90 days, 12 months or your own dates, at most 366 days. Days are UTC. Under each chart you can open the same numbers as a table.

| You see | It means |
|---|---|
| An empty stretch at the start of a chart | Nothing was recorded yet. Not zero |
| "Fewer than 10" | Hidden to protect a small group |
| "No rate" | There is nothing to divide by yet |
| "Outdated" | The totals were not calculated for more than 12 hours. See System health |

- **Recommendations:** "after a click" means that the same customer opened the product in this section and bought it within 7 days. It does not prove that the suggestion was the reason. Purchases are known only for adult customers who allowed it.
- **Routines:** numbers of saved routines become smaller when customers delete their data.
- **Questionnaire:** how many started or stopped halfway was never recorded and cannot be shown.

What each number means exactly: [analytics specification](PHASE_05_ANALYTICS_SPEC.md).

## System health

| Message | What to do |
|---|---|
| Everything is running | Nothing |
| The last calculation failed | Wait: it is tried again after 30 minutes. If it stays, ask the technical team |
| The totals are outdated | **Update now**. If it does not help, the technical team checks the background worker |
| Some tasks failed for good | See the list. **Run again** starts one again. A reminder that is too late is skipped, not sent |
| Tasks are overdue, or background work is paused | The technical team checks the server |

Tasks can concern a customer, so their content is never shown. Orders and shipments are not listed here.

## Files

**Export CSV** on Catalogue readiness and the analytics pages uses the filters and period you see. The files open in Excel with correct Arabic. They hold no customers.

- At most 10,000 products. Narrow the filters if there are more.
- Two exports at a time. If you are asked to wait, try again shortly.
- Each export is noted in the change history.

## Change history

Everything changed in Skin Intelligence: products, rules, questions, structures, settings, tasks and exports, with person, time, and old and new values. Opening a customer's skin profile is listed too, without the answers.
